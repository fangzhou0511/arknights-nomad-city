// This helper runs through the bundled Node executable, never through HTTP.
// Return summary fields only. In particular never return room bodies or tokens.
import { DatabaseSync, backup } from "node:sqlite";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

function validate(db) {
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()) {
    throw new Error("存档数据库不完整。");
  }
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view') OR sql LIKE 'CREATE VIRTUAL TABLE%'").get() ||
      db.prepare("SELECT value FROM metadata WHERE key='schema'").get()?.value !== "1") {
    throw new Error("这份存档的格式与当前游戏不兼容。");
  }
  // Early releases have fewer optional tables, which RoomStore adds on startup.
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(t => t.name));
  for (const name of ["rooms", "feedback", "commands", "metadata"]) {
    if (!tables.has(name)) throw new Error("缺少游戏数据表。");
  }
  db.prepare("SELECT id, kind, message, created_at FROM feedback LIMIT 0").all();
  db.prepare("SELECT room_id, player_id, command_id, response FROM commands LIMIT 0").all();
  for (const name of ["room_saves", "room_history", "public_rooms", "packs"]) {
    if (tables.has(name) && db.prepare("SELECT 1 FROM " + name + " WHERE NOT json_valid(body) LIMIT 1").get()) {
      throw new Error("存档中的对局数据已损坏。");
    }
  }
  if (db.prepare(
    "SELECT 1 FROM rooms WHERE NOT json_valid(body) OR json_extract(body,'$.id') IS NOT id " +
    "OR json_extract(body,'$.revision') IS NOT revision OR json_type(body,'$.seats') IS NOT 'array' " +
    "OR coalesce(json_type(body,'$.game'),'') NOT IN ('object','null') " +
    "OR (json_type(body,'$.game')='object' AND (json_type(body,'$.game.round') IS NOT 'integer' " +
    "OR json_type(body,'$.game.phase') IS NOT 'text')) LIMIT 1"
  ).get()) throw new Error("存档中的房间记录无法识别。");
  return db.prepare("SELECT count(*) AS count FROM rooms").get().count;
}

// Always build on a private copy. Only the selected room's durable data crosses
// the boundary. Matchmaking, feedback and transient seat requests never do.
function sameIdentity(a,b,id) {
  if (!a.createdAt || !b.createdAt) throw Error(id+" 同号对局缺少创建标识，无法确认身份，已停止覆盖。");
  if (a.createdAt!==b.createdAt) throw Error(id+" 同号不同对局，已停止覆盖。");
}
function transferRoom(source, output, ids, single, subset=false) {
  if (!ids.length || new Set(ids).size!==ids.length || ids.some(id=>!/^[A-Z0-9]{6}$/.test(id)) || existsSync(output) === (single||subset)) throw Error("房间或暂存路径无效。");
  validate(source);
  const dest = new DatabaseSync(output);
  const has = (db, table) => db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table);
  try {
    dest.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE;");
    if (single || subset) {
      dest.exec("CREATE TABLE rooms(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,body TEXT NOT NULL,updated_at TEXT NOT NULL);"+
        "CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);INSERT INTO metadata VALUES('schema','1');"+
        "CREATE TABLE feedback(id TEXT PRIMARY KEY,kind TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);"+
        "CREATE TABLE commands(room_id TEXT NOT NULL REFERENCES rooms(id),player_id TEXT NOT NULL,command_id TEXT NOT NULL,response TEXT NOT NULL,PRIMARY KEY(room_id,player_id,command_id));"+
        "CREATE TABLE public_rooms(id TEXT PRIMARY KEY REFERENCES rooms(id),body TEXT NOT NULL,created_at TEXT NOT NULL);"+
        "CREATE TABLE room_saves(id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id),created_at TEXT NOT NULL,summary TEXT NOT NULL,body TEXT NOT NULL);"+
        "CREATE TABLE room_history(room_id TEXT NOT NULL REFERENCES rooms(id),seq INTEGER NOT NULL,kind TEXT NOT NULL,log_length INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(room_id,seq));"+
        "CREATE TABLE packs(hash TEXT PRIMARY KEY,body TEXT NOT NULL,created_at INTEGER NOT NULL)");
      if(single)dest.prepare("INSERT INTO metadata VALUES('desktopRoom',?)").run(ids[0]);
    }
    validate(dest);
    dest.exec("BEGIN IMMEDIATE");
    const packs = new Set();
    const collect = text => {
      for (const m of text.matchAll(/"(?:mod-|fan-m)([0-9a-f]{16})-/g)) packs.add(m[1]);
    };
    let count=0;
    for(const id of ids){
    const room = source.prepare("SELECT id,revision,body,updated_at FROM rooms WHERE id=?").get(id);
    if (!room) throw Error("备份中没有这个房间。");
    collect(room.body);
    const tables = [
      ["commands","room_id","room_id,player_id,command_id,response"],
      ["room_saves","room_id","id,room_id,created_at,summary,body"],
      ["room_history","room_id","room_id,seq,kind,log_length,body"],
      ["public_rooms","id","id,body,created_at"],
    ];
    const prior = dest.prepare("SELECT body FROM rooms WHERE id=?").get(id);
    if (prior) {
      const a=JSON.parse(prior.body), b=JSON.parse(room.body);
      sameIdentity(a,b,id);
    }
    dest.prepare("INSERT INTO rooms(id,revision,body,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,body=excluded.body,updated_at=excluded.updated_at")
      .run(id,room.revision,room.body,room.updated_at);
    if(has(dest,"seat_claims"))dest.prepare("DELETE FROM seat_claims WHERE room_id=?").run(id);
    for(const [name,field,cols] of tables) {
      if(has(dest,name))dest.prepare("DELETE FROM "+name+" WHERE "+field+"=?").run(id);
      if(!has(source,name))continue;
      for(const row of source.prepare("SELECT "+cols+" FROM "+name+" WHERE "+field+"=?").iterate(id)) {
        const keys=cols.split(",");
        if(row.body) collect(row.body);
        dest.prepare("INSERT INTO "+name+"("+cols+") VALUES("+keys.map(()=>"?").join(",")+")").run(...keys.map(k=>row[k]));
      }
    }
    if(ids.length>1)console.log("PROGRESS "+(++count)+"/"+ids.length);
    }
    for (const hash of packs) {
      const pack=source.prepare("SELECT body,created_at FROM packs WHERE hash=?").get(hash);
      if(!pack)throw Error("房间引用的模组缺失，已停止。");
      const current=dest.prepare("SELECT body FROM packs WHERE hash=?").get(hash);
      if(current && current.body!==pack.body)throw Error("本机模组与存档冲突，已停止。");
      if(!current)dest.prepare("INSERT INTO packs(hash,body,created_at) VALUES(?,?,?)").run(hash,pack.body,pack.created_at);
    }
    validate(dest);
    dest.exec("COMMIT");
    return true;
  } finally { dest.close(); }
}

// Stable ordering keeps VACUUM and unrelated rooms from changing a room stamp.
function fingerprints(db,only) {
  const hashes=new Map();
  const tables=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(t=>t.name));
  for(const [table,key,order] of [["rooms","id","id"],["commands","room_id","player_id,command_id"],
    ["room_saves","room_id","id"],["room_history","room_id","seq"],["public_rooms","id","id"]]){
    if(!tables.has(table))continue;
    const rows=db.prepare("SELECT * FROM "+table+(only?" WHERE "+key+"=?":"")+" ORDER BY "+key+","+order);
    for(const row of rows.iterate(...(only?[only]:[]))){
      const id=row[key];
      if(!hashes.has(id))hashes.set(id,createHash("sha256"));
      hashes.get(id).update(JSON.stringify([table,row]));
    }
  }
  return new Map([...hashes].map(([id,h])=>[id,h.digest("hex")]));
}

async function run() {
  const [, , command, path, target] = process.argv;
  if(command==="timelines")return process.argv.slice(3).map(file=>{
    let db;try{db=new DatabaseSync(file,{readOnly:true});db.exec("PRAGMA trusted_schema=OFF");validate(db);return summary(db);}catch{return null;}finally{db?.close();}
  });
  if (command === "batch" || command === "inspect") {
    return process.argv.slice(3).map(file => {
      const db = new DatabaseSync(file, {readOnly:true, timeout:5000});
      try {
        db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
        return validate(db)>=(command==="inspect"?0:1) && !db.prepare("SELECT 1 FROM metadata WHERE key='desktopRoom'").get();
      } catch (e) {
        // Don't cache transient open/read/locking failures as damaged backups.
        const schemaError = e.errcode === 1 && /no such (table|column)/i.test(e.message);
        if (e.code && !schemaError && ![11,26].includes(e.errcode)) throw e;
        return false;
      } finally { db.close(); }
    });
  }
  // The caller supplies a second disposable snapshot. RoomStore can upgrade
  // its schema, so it must never open the source archive or the reviewed copy.
  if(command==="restore-check"){
    if(!/[\\/]\.save-[0-9a-f]{32}\.tmp$/.test(path))throw Error("仅允许检查临时副本。");
    const db=new DatabaseSync(path,{readOnly:true});
    const ids=[], refs=new Set();
    try{
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
      validate(db);
      for(const t of ["rooms","room_history","room_saves","public_rooms"]){
        if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'").get(t))continue;
        const id=t==="rooms"||t==="public_rooms"?"id":"room_id";
        for(const row of db.prepare("SELECT "+id+" AS id,body FROM "+t+(target?" WHERE "+id+"=?":"")).iterate(...(target?[target]:[]))){
          if(t==="rooms")ids.push(row.id);
          for(const m of row.body.matchAll(/"(?:mod-|fan-m)([0-9a-f]{16})-/g))refs.add(m[1]);
        }
      }
      if(target&&!ids.length)throw Error("没有所选房间。");
      for(const h of refs)if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='packs'").get()||
        !db.prepare("SELECT 1 FROM packs WHERE hash=?").get(h))throw Error("存档缺少模组 "+h);
    }finally{db.close();}
    const {RoomStore}=await import(pathToFileURL(resolve("apps/server/src/store.ts")).href);
    let store;
    try{
      store=new RoomStore(path);
      for(const id of ids)if(store.get(id)?.id!==id)throw Error();
    }catch{throw Error("当前游戏不能读取这些房间，请检查模组及版本。");}
    finally{store?.close();}
    return true;
  }
  if(command==="trial"){
    if(!/^[A-Z0-9]{6}$/.test(target)||!/[\\/]\.save-[0-9a-f]{32}\.tmp$/.test(path))throw Error("需要独立试开副本。");
    const {RoomStore}=await import(pathToFileURL(resolve("apps/server/src/store.ts")).href);
    const {projectView}=await import(pathToFileURL(resolve("packages/rules/src/engine.ts")).href);
    let store;
    try{
      store=new RoomStore(path);
      const room=store.get(target);
      if(room?.id!==target||!Array.isArray(room.seats))throw Error();
      const seats=room.seats.map((seat,i)=>{
        if(typeof seat.name!=="string")throw Error();
        if(room.game)projectView(room.game,seat.id);
        const role=(seat.id===room.hostId?"房主 · ":"")+(seat.bot?"人机":"玩家");
        return (i+1)+"    "+seat.name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu,"").slice(0,40)+"    "+role;
      });
      const state=room.game?"第 "+Number(room.game.round)+" 回合":"待开局";
      return [target+"    "+state+(room.ended||room.game?.phase==="finished"?" · 已结束":""),
        seats.length+" 个席位    "+store.countSaves(target)+" 份房间存档","",...seats];
    }catch{throw Error("试开失败，请检查房间数据、模组和游戏版本。");}
    finally{store?.close();}
  }
  if(command==="remove") {
    if(!/^[A-Z0-9]{6}$/.test(target))throw Error("房间号无效");
    const db=new DatabaseSync(path);
    try {
      db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      for(const name of ["seat_claims","commands","room_saves","room_history","public_rooms","rooms"])
        if(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name))
          db.prepare("DELETE FROM "+name+" WHERE "+(["rooms","public_rooms"].includes(name)?"id":"room_id")+"=?").run(target);
      validate(db); db.exec("COMMIT"); return true;
    } finally {db.close();}
  }
  const db = new DatabaseSync(path, { readOnly: true, timeout: 5000 });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
    if (["single","merge","subset"].includes(command))
      return transferRoom(db,target,process.argv.slice(5),command==="single",command==="subset");
    if(command==="details"){
      const id=process.argv[5];
      const inspect=d=>{
        const refs=new Map(), counts=[0,0,0], marks=[];
        const has=t=>d?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(t);
        for(const [i,[t,key,order]] of [["rooms","id","id"],["room_saves","room_id","id"],["room_history","room_id","seq"],["public_rooms","id","id"]].entries()){
          const hash=createHash("sha256");
          if(has(t))for(const row of d.prepare("SELECT * FROM "+t+" WHERE "+key+"=? ORDER BY "+order).iterate(id)){
            if(i===0){
              const seats=JSON.parse(row.body).seats;
              counts[i]=seats.length;hash.update(JSON.stringify(seats));
            }else if(i<3){counts[i]++;hash.update(JSON.stringify(row));}
            for(const m of row.body.matchAll(/"(?:mod-|fan-m)([0-9a-f]{16})-/g))refs.set(m[1],null);
          }
          marks.push(hash.digest("hex"));
        }
        if(has("packs")){
          const q=d.prepare("SELECT body FROM packs WHERE hash=?");
          for(const h of refs.keys()){
            const pack=q.get(h);
            if(pack)refs.set(h,createHash("sha256").update(pack.body).digest("hex"));
          }
        }
        return {counts,marks,refs};
      };
      const other=target==="-"?null:new DatabaseSync(target,{readOnly:true,timeout:5000});
      try{
        other?.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
        const a=inspect(other),b=inspect(db);
        const lines=["席位","存档槽位","历史记录"].map((k,i)=>k+"　"+a.counts[i]+" → "+b.counts[i]+(a.marks[i]===b.marks[i]?"　相同":"　有变化"));
        lines.push("模组依赖　"+a.refs.size+" → "+b.refs.size);
        for(const [title,keys] of [["新增",[...b.refs.keys()].filter(h=>!a.refs.has(h))],["移除",[...a.refs.keys()].filter(h=>!b.refs.has(h))],
          ["同标识内容变化",[...b.refs.keys()].filter(h=>a.refs.has(h)&&a.refs.get(h)!==b.refs.get(h))],["备份缺包",[...b.refs.keys()].filter(h=>!b.refs.get(h))]]){
          if(keys.length)lines.push(title+" "+keys.length+" 项　"+keys.slice(0,4).join("、")+(keys.length>4?"…":""));
        }
        return lines;
      }finally{other?.close();}
    }
    if(command==="preflight"){
      const other=new DatabaseSync(target,{readOnly:true,timeout:5000});
      try {
        const ids=process.argv.slice(5);
        const has=(d,t)=>d.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(t);
        const refs=new Set();
        let selectedBytes=0;
        for(const id of ids){
          const a=db.prepare("SELECT body FROM rooms WHERE id=?").get(id);
          const b=other.prepare("SELECT body FROM rooms WHERE id=?").get(id);
          if(!a)throw Error("找不到对局 "+id);
          const x=JSON.parse(a.body),y=b&&JSON.parse(b.body);
          if(y)sameIdentity(x,y,id);
          for(const t of ["rooms","room_saves","room_history","public_rooms","commands"]){
            if(!has(db,t))continue;
            const key=t==="rooms"||t==="public_rooms"?"id":"room_id";
            for(const r of db.prepare("SELECT * FROM "+t+" WHERE "+key+"=?").iterate(id)){
              selectedBytes+=Buffer.byteLength(JSON.stringify(r))+64;
              if(!r.body)continue;
              for(const m of r.body.matchAll(/"(?:mod-|fan-m)([0-9a-f]{16})-/g))refs.add(m[1]);
            }
          }
        }
        for(const h of refs){
          const get=d=>has(d,"packs")&&d.prepare("SELECT body FROM packs WHERE hash=?").get(h);
          const pack=get(db),prior=get(other);
          if(pack&&!prior)selectedBytes+=Buffer.byteLength(pack.body)+64;
          if(!pack||prior&&prior.body!==pack.body)throw Error("缺少模组或与本机冲突 "+h);
        }
        return selectedBytes;
      } finally {other.close();}
    }
    if(command==="stamp"){
      const row=db.prepare("SELECT body,updated_at FROM rooms WHERE id=?").get(target);
      if(!row)throw Error("房间已不存在。");
      const body=JSON.parse(row.body);
      const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
      return (body.createdAt?hash([target,body.createdAt]):hash(row))+"-"+fingerprints(db,target).get(target);
    }
    if (command === "roomtag")
      return db.prepare("SELECT value FROM metadata WHERE key='desktopRoom'").get()?.value ?? "";
    if (command === "progress") {
      const rows = [...fingerprints(db)];
      return rows.length ? createHash("sha256").update(JSON.stringify(rows)).digest("hex").slice(0, 16).toUpperCase() : "";
    }
    if(command==="seats"){
      const tokens=JSON.parse(readFileSync(0,"utf8").trim());
      const keys=[];
      const lookup=db.prepare("SELECT body FROM rooms WHERE id=?");
      for(const [id,digest] of Object.entries(tokens)){
        if(!/^[A-Z0-9]{6}$/.test(id)||!/^[a-f0-9]{64}$/.test(digest))continue;
        const row=lookup.get(id);
        if(!row)continue;
        const room=JSON.parse(row.body);
        if(room.createdAt && !room.ended && room.game?.phase && !["finished","lobby"].includes(room.game.phase) &&
          room.seats.some(s=>s && !s.bot && s.tokenHash===digest))
          keys.push(id+"-"+createHash("sha256").update(JSON.stringify([id,room.createdAt])).digest("hex").slice(0,24));
      }
      return keys;
    }
    if(command==="verify-pin"){
      const [key,digest]=readFileSync(0,"utf8").trim().split(" ");
      if(!/^[A-Z0-9]{6}-[0-9a-f]{24}$/.test(key)||!/^[a-f0-9]{64}$/.test(digest))return false;
      const row=db.prepare("SELECT body FROM rooms WHERE id=?").get(key.slice(0,6));
      if(!row)return false;
      const room=JSON.parse(row.body);
      return !!(room.createdAt && room.game?.phase && !["finished","lobby"].includes(room.game.phase) && !room.ended &&
        createHash("sha256").update(JSON.stringify([key.slice(0,6),room.createdAt])).digest("hex").slice(0,24)===key.slice(7) &&
        room.seats.some(s=>s && !s.bot && s.tokenHash===digest));
    }
    if(command==="home"||command==="players"){
      const names=Object.create(null);
      const add=(id,name)=>{
        if(typeof id==='string' && /^[a-zA-Z0-9_-]{1,120}$/.test(id) &&
           typeof name==='string' && name.trim() && !/[\x00-\x1f]/.test(name))names[id]=name.trim().slice(0,64);
      };
      try {
        const defs=await import(pathToFileURL(resolve("packages/rules/src/oripathy-data.ts")).href);
        for(const x of defs.ALL_ENTREPRENEURS)add(x.id,x.name);
      }catch{} // Older game builds still have the built-in fallback.
      try{
        const packs=db.prepare("SELECT hash,body FROM packs WHERE hash IN (SELECT DISTINCT substr(json_extract(p.value,'$.oripathy.entrepreneur'),6,16) FROM rooms r,json_each(r.body,'$.game.players') p WHERE json_extract(p.value,'$.oripathy.entrepreneur') LIKE 'fan-m%') LIMIT 200");
        for(const {hash,body} of packs.iterate()){
          if(!/^[a-f0-9]{16}$/.test(hash))continue;
          try{for(const {expert} of JSON.parse(body).cards)if(expert?.id)add('fan-m'+hash+'-'+expert.id,expert.name);}catch{}
        }
      }catch{}
      if(command==="players")return summary(db,false,true,names);
      return {rooms:summary(db,false),names};
    }
    if(command==="ids")return db.prepare("SELECT id FROM rooms ORDER BY updated_at DESC").all();
    if(command==="list")return summary(db,false);
    if (command === "summary" || command === "timeline") {
      if (command === "timeline") validate(db);
      return summary(db);
    }
    if (command === "snapshot" && target && !existsSync(target)) {
      await backup(db, target);
      return true;
    }
    if (command === "check") return validate(db);
    throw new Error("存档操作无效。");
  } finally {
    db.close();
  }
}

try {
  console.log(JSON.stringify(await run()));
} catch (e) {
  console.error(e.code === "ERR_SQLITE_ERROR"
    ? "数据库损坏、正被占用或与当前版本不兼容。请检查文件后重试。"
    : e.message);
  process.exitCode = 1;
}

function summary(db,full=true,players=false,names={}){
      const details=players?db.prepare("SELECT body FROM rooms WHERE id=?"):null;
      function extra(id){
        if(!details)return {};
        const text=details.get(id)?.body??"{}";
        const roles=Object.values(JSON.parse(text).game?.players??{}).map(x=>x?.oripathy?.entrepreneur)
          .filter(x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,120}$/.test(x)).slice(0,32).map(x=>names[x]||x);
        const mods=new Set();
        for(const m of text.matchAll(/"(?:mod-|fan-m)([0-9a-f]{16})-/g))mods.add(m[1]);
        return {roles,mods:[...mods].slice(0,32)};
      }
      const marks=full?fingerprints(db):new Map();
      const rows = db.prepare(
        "SELECT id, json_extract(body,'$.createdAt') AS createdAt, updated_at AS updated, json_array_length(body,'$.seats') AS seats, " +
        "json_extract(body,'$.game.round') AS round, json_extract(body,'$.game.phase') AS phase, " +
        (players?"(SELECT json_group_array(json_extract(s.value,'$.name')) FROM json_each(rooms.body,'$.seats') s WHERE s.type='object') AS names, ":"")+
        "json_type(body,'$.ended')='object' AS ended FROM rooms ORDER BY updated_at DESC"
      ).all();
      return rows.map(row => ({
        ...extra(row.id),
        players:players?JSON.parse(row.names).filter(n=>typeof n==="string"):undefined,
        id: row.id, created:row.createdAt ? createHash("sha256").update(JSON.stringify([row.id,row.createdAt])).digest("hex").slice(0,24):"", fingerprint:marks.get(row.id), updated: row.updated, seats: row.seats, round: row.round, phase: row.phase,
        progress: row.ended || row.phase === "finished" ? "已结束"
          : row.round == null ? "待开局" : "第 " + row.round + " 回合"
      }));
}
