// Embedded in the desktop client. Run only in the isolated local transfer view.
(() => {
  "use strict";
  const seat = /^nomad:seat:[A-Z0-9]{6}$/;
  const local = {
    player: ["nomad:nickname", "nomad:practice:1"],
    creator: ["nomad:creator-places", "nomad:ai-way"],
    mods: ["nomad:diy:1", "nomad:scenarios:1"],
    settings: ["nomad:audio:1", "nomad-journal-window"],
  };
  // Both categories share one database. A category owns only its own stores.
  const dbs = {
    "nomad-card-packs": { drafts: "creator", packs: "mods" },
    "nomad-campaigns": { archives: "mods" },
    "nomad-workshop-history": { copies: "mods" },
    "nomad-creator": { versions: "creator", pictures: "creator", bin: "creator", kept: "creator" },
  };
  const record = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const text = x => typeof x === "string";
  function check(ok) {
    if (!ok) throw Error("迁移资料格式不正确，或缺少关联内容。");
  }
  function context(keys) {
    check(window === window.top && location.origin === "http://127.0.0.1:3000" &&
      document.title === "local-transfer");
    check(Array.isArray(keys) && keys.every(k => text(k) && Object.hasOwn(local, k)) &&
      new Set(keys).size === keys.length);
  }
  const matches = (category, name) => local[category].includes(name) ||
    (category === "player" && seat.test(name));
  function localRows(category) {
    const rows = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (matches(category, key)) rows.push([key, localStorage.getItem(key)]);
    }
    return rows.sort(([a], [b]) => a < b ? -1 : Number(a > b));
  }

  function open(name) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        // Even a mods-only first import must leave the drafts store available.
        for (const store of Object.keys(dbs[name])) request.result.createObjectStore(store,
          store === "archives" ? {keyPath:"id"} : undefined);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error("本机资料正被占用。"));
      request.onsuccess = () => resolve(request.result);
    });
  }
  async function stores(data, keys, writing, changes = null) {
    for (const [name, owners] of Object.entries(dbs)) {
      const names = Object.keys(owners).filter(s => keys.includes(owners[s]) &&
        (!changes || changes[s]));
      if (!names.length) continue;
      const db = await open(name);
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(names, writing ? "readwrite" : "readonly");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error || Error("本机资料操作中止。"));
          try {
            for (const key of names) {
              const store = tx.objectStore(key);
              const section = data[owners[key]];
              if (changes) {
                for (const id of changes[key].remove) store.delete(id);
                for (const [id, value] of changes[key].add) store.add(value, id);
              } else if (writing) {
                // A legacy or partial export has no authority over omitted stores.
                if (!Object.hasOwn(section,key)) continue;
                store.clear();
                for (const [id, value] of section[key]) {
                  if (key === "archives") store.add(value);
                  else store.add(value, id);
                }
              } else {
                const rows = section[key] = [];
                const cursor = store.openCursor();
                cursor.onsuccess = () => {
                  const current = cursor.result;
                  if (!current) return;
                  rows.push([current.key, current.value]);
                  current.continue();
                };
              }
            }
          } catch (error) { tx.abort(); reject(error); }
        });
      } finally { db.close(); }
    }
  }

  // V56 content identifiers. Check media and published packs before any clear().
  function mediaId(value) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < value.length; i++) {
      a = Math.imul(a ^ value.charCodeAt(i), 2654435761);
      b = Math.imul(b ^ value.charCodeAt(i), 1597334677);
    }
    return value.length + "-" + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  function canonical(value) {
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (!record(value)) return JSON.stringify(value ?? null);
    return "{" + Object.keys(value).filter(k => value[k] !== undefined).sort()
      .map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  async function digestOf(pack, length = 32) {
    const bytes = new TextEncoder().encode(canonical(pack));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest.subarray(0, length), b => b.toString(16).padStart(2, "0")).join("");
  }
  function packShape(pack) {
    // Incomplete drafts are allowed. Do not try to play or publish them.
    check(record(pack) && pack.format === "nomad-diy/2" && text(pack.name) &&
      Array.isArray(pack.cards) && record(pack.images) &&
      (pack.sounds === undefined || record(pack.sounds)));
  }
  function validateCreator(section) {
    for (const [key, draft] of [...section.drafts, ...section.bin]) {
      check(record(draft) && draft.id === key && Number.isFinite(draft.updated));
      packShape(draft.pack);
    }
    const media = new Map(section.pictures);
    for (const [id, data] of media) check(text(data) && mediaId(data) === id);
    for (const [key, version] of section.versions) {
      check(record(version) && text(version.draft) && Number.isSafeInteger(version.at) &&
        key === version.draft + "/" + String(version.at).padStart(15, "0"));
      packShape(version.pack);
      for (const refs of [version.pack.images, version.pack.sounds || {}])
        for (const id of Object.values(refs)) check(media.has(id));
    }
    for (const [key, item] of section.kept) {
      check(["clipboard", "favourites", "combos"].includes(key));
      check(key === "favourites" ? Array.isArray(item) : record(item));
    }
  }
  async function validateMods(section) {
    const packs = new Map(section.packs);
    for (const [id,p] of section.archives || []) {
      check(record(p) && p.id === id && text(p.name) && text(p.campaign) &&
        /^[a-f0-9]{16}$/.test(p.hash) && Number.isSafeInteger(p.rev) && p.rev >= 0 &&
        Array.isArray(p.log) && Array.isArray(p.chapters) && p.chapters.length > 0 &&
        p.chapters.every(c => record(c) && text(c.id) && text(c.scenario) && record(c.carry)) &&
        (!p.run || (record(p.run.game) && p.chapters.some(c => c.id === p.run.chapter))));
    }
    for (const [id, pack] of [...packs,...(section.copies || [])]) {
      packShape(pack);
      check(await digestOf(pack, 8) === id);
    }
    const entry = new Map(section.local).get("nomad:diy:1");
    if (entry === undefined) return;
    const catalogue = JSON.parse(entry);
    const groups = Array.isArray(catalogue) ? catalogue : catalogue.packs;
    check(Array.isArray(groups) && groups.length <= 32);
    for (const group of groups) {
      check(record(group) && group.format === "nomad-diy/1" && text(group.name) && Array.isArray(group.cards));
      for (const card of group.cards) {
        check(text(card));
        const ref = /^mod-([a-f0-9]{16})-/.exec(card);
        if (ref) check(packs.has(ref[1]));
      }
    }
  }
  function validateLocal(category, name, value) {
    check(matches(category, name) && text(value));
    if (seat.test(name)) return check(/^(?:[a-zA-Z0-9_-]{43}|[a-f0-9]{64})$/.test(value));
    if (name === "nomad:nickname") return check(value.length <= 20 && !/[\x00-\x1f]/.test(value));
    if (name === "nomad:ai-way") return check(value === "agent" || value === "chat");
    let parsed;
    try { parsed = JSON.parse(value); } catch { check(false); }
    if (name === "nomad:creator-places" || name === "nomad:scenarios:1") check(Array.isArray(parsed));
    else check(record(parsed) || name === "nomad:diy:1" && Array.isArray(parsed));
  }
  async function validate(data, keys) {
    check(record(data) && Object.keys(data).length === keys.length);
    for (const category of keys) {
      check(Object.hasOwn(data, category));
      const section = data[category];
      const names = ["local"];
      for (const owners of Object.values(dbs))
        for (const name of Object.keys(owners)) if (owners[name] === category &&
          (!["archives","copies"].includes(name) || Object.hasOwn(section,name))) names.push(name);
      check(record(section) && names.length === Object.keys(section).length);
      for (const name of names) {
        check(Object.hasOwn(section, name) && Array.isArray(section[name]));
        const seen = new Set();
        for (const row of section[name]) {
          check(Array.isArray(row) && row.length === 2 && text(row[0]) && row[0] && !seen.has(row[0]));
          seen.add(row[0]);
          if (name === "local") validateLocal(category, row[0], row[1]);
        }
      }
      if (category === "creator") validateCreator(section);
      if (category === "mods") await validateMods(section);
    }
  }

  window.exportProfile = async keys => {
    context(keys);
    const data = Object.fromEntries(keys.map(k => [k, { local: localRows(k) }]));
    await stores(data, keys, false);
    await validate(data, keys);
    return data;
  };
  function modItems(section) {
    const result=section.packs.map(([id,p])=>({key:id,name:p.name,label:"卡包",value:p}));
    for(const [id,p] of section.archives || []) result.push({key:"campaign:"+id,store:"archives",name:p.name,label:"战役进度",value:p});
    if(section.copies?.length)result.push({key:"history",store:"copies",name:"工坊版本记录",label:"模组历史",value:section.copies});
    for(const [field,json] of section.local){
      const list=JSON.parse(json), groups=Array.isArray(list)?list:list.packs;
      groups.forEach((value,i)=>result.push({key:field+"#"+i,field,i,value,
        name:String(value?.name??value?.id??i+1),label:field.includes("diy")?"卡组":"剧本"}));
    }
    return result;
  }
  function dependencies(items){
    const ids=new Set();
    for(const it of items){
      if(it.store==="archives")ids.add(it.value.hash);
      else if(it.store)continue;
      else if(!it.field)ids.add(it.key);
      else for(const m of JSON.stringify(it.value).matchAll(/mod-([a-f0-9]{16})-/g))ids.add(m[1]);
    }
    return ids;
  }
  async function inspectMods(v){
    await validate({mods:v},["mods"]);
    const {mods}=await window.exportProfile(["mods"]), local=modItems(mods);
    const items=modItems(v), stamp=await digestOf(mods);
    const rows=items.map(it=>{
      const same=local.filter(x=>it.store?x.key===it.key:!x.store && x.field===it.field && x.name===it.name);
      it.old=same.length===1?same[0]:null;
      const equal=same.some(x=>canonical(x.value)===canonical(it.value));
      if(it.store && it.old && !equal)return [it.key,it.label+" · "+it.name,it.store==="archives"?"保留两份进度":"合并版本记录"];
      return [it.key,it.label+" · "+it.name+(it.field?"":" · "+it.key),
        equal?"相同，跳过":it.old?"替换同名项":same.length?"新增（多项同名）":"新增"];
    });
    const groups=local.filter(it=>it.field==="nomad:diy:1").length;
    const addedGroups=items.filter((it,i)=>it.field==="nomad:diy:1"&&!it.old&&!rows[i][2].startsWith("相同")).map(it=>it.key);
    return {mods,items,stamp,rows,groups,addedGroups};
  }
  window.exportList=async (key,v,rooms)=>{
    const rows=key==="creator"?v.drafts.map(([id,d])=>[id,d.pack.name,"含关联历史和媒体"]):
      key==="mods"?modItems(v).map(it=>[it.key,it.label+" · "+it.name,"含所需卡包"]):
      v.local.filter(([k])=>!seat.test(k)||rooms===null||rooms.includes(k.slice(11)))
        .map(([k])=>[k,seat.test(k)?"席位 "+k.slice(11):k.includes("nickname")?"昵称":"练习记录","敏感资料"]);
    if(key==="creator")rows.push(["","收藏、回收站和其他工坊资料","仅在勾选全部作品时附带"]);
    return {rows,stamp:await digestOf(v)};
  };
  window.selectedExport=async (key,v,ids,stamp)=>{
    check(stamp===await digestOf(v));
    const included=new Set(ids);
    let out;
    if(key==="creator"){
      const drafts=v.drafts.filter(([id])=>included.has(id));
      if(included.has("")&&drafts.length===v.drafts.length)return v;
      const versions=v.versions.filter(([,h])=>included.has(h.draft));
      const refs=new Set(versions.flatMap(([,h])=>[...Object.values(h.pack.images),...Object.values(h.pack.sounds||{})]));
      out={drafts,versions,pictures:v.pictures.filter(([id])=>refs.has(id)),local:[],bin:[],kept:[]};
    }else if(key==="mods"){
      const items=modItems(v).filter(it=>included.has(it.key)),needed=dependencies(items);
      const local=[];
      for(const [field,json] of v.local){
        const groups=items.filter(x=>x.field===field).map(x=>x.value);
        const obj=JSON.parse(json);
        if(groups.length)local.push([field,JSON.stringify(Array.isArray(obj)?groups:
          {...obj,packs:groups,activity:included.has("history")?obj.activity:[]})]);
      }
      out=items.length===modItems(v).length?v:{local,packs:v.packs.filter(([id])=>needed.has(id)),
        archives:(v.archives||[]).filter(([id])=>included.has("campaign:"+id)),
        copies:(v.copies||[]).filter(([id])=>included.has("history")||needed.has(id))};
    }else out={local:v.local.filter(([id])=>included.has(id))};
    await validate({[key]:out},[key]);return out;
  };
  window.modPlan=async v=>{
    const {stamp,rows,groups,addedGroups}=await inspectMods(v);
    return {stamp,rows,groups,addedGroups};
  };
  window.mergeMods=async(v,keys,expected)=>{
    const {mods,items,stamp,rows}=await inspectMods(v);
    check(stamp===expected);
    const chosen=items.filter((x,i)=>keys.includes(x.key)&&!rows[i][2].startsWith("相同"));
    if(!chosen.length)return;
    const local=new Map(mods.local.map(([k,j])=>[k,JSON.parse(j)])), replaced=new Set();
    for(const it of chosen.filter(x=>x.field)){
      if(!local.has(it.field))local.set(it.field,[]);
      const obj=local.get(it.field), list=Array.isArray(obj)?obj:obj.packs;
      if(it.old){check(!replaced.has(it.old.key));replaced.add(it.old.key);list[it.old.i]=it.value;}
      else list.push(it.value);
    }
    const neededHistory=dependencies(chosen);
    const copies=new Map(mods.copies);
    const history=chosen.some(x=>x.store==="copies");
    for(const [id,pack] of v.copies||[])if(history||neededHistory.has(id))copies.set(id,pack);
    mods.copies=[...copies];
    for(const it of chosen.filter(x=>x.store==="archives")){
      const p=it.old?{...it.value,id:crypto.randomUUID(),name:it.name+" · 导入"}:it.value;
      mods.archives.push([p.id,p]);
    }
    const catalog="nomad:diy:1";
    if(history && local.has(catalog)){
      const before=local.get(catalog), obj=Array.isArray(before)?{packs:before}:before;
      const incoming=JSON.parse(new Map(v.local).get(catalog)||"{}");
      const existing=new Map((obj.activity||[]).map(x=>[x.name,x]));
      for(const row of incoming.activity||[]){
        if(!obj.packs.some(g=>g.name===row.name))continue;
        const old=existing.get(row.name);
        const past=[...(old?.past||[]),...row.past].filter((r,i,a)=>copies.has(r.hash)&&a.findIndex(x=>x.hash===r.hash)===i).slice(0,5);
        existing.set(row.name,{...(old||row),past});
      }
      local.set(catalog,{...obj,activity:[...existing.values()]});
    }
    mods.local=Array.from(local,([k,v])=>[k,JSON.stringify(v)]);
    const packs=new Map(mods.packs), needed=dependencies(chosen);
    const retained=dependencies(modItems(mods).filter(x=>x.field));
    for(const it of chosen)if(!it.store && !it.field && it.old && !retained.has(it.old.key))packs.delete(it.old.key);
    for(const [id,p] of v.packs)if(needed.has(id))packs.set(id,p);
    mods.packs=[...packs];
    await validate({mods},["mods"]);
    await window.importProfile({mods},["mods"]);
    window.extra=[...needed];
  };
  // Verify against the complete live creator section, including shared media and the bin.
  async function inspectCreator(incoming) {
    context(["creator"]);
    await validate({ creator: incoming }, ["creator"]);
    const { creator } = await window.exportProfile(["creator"]);
    const drafts = new Map(creator.drafts);
    const bin = new Map(creator.bin);
    const histories = new Set(creator.versions.map(([, v]) => v.draft));
    let remaining=240000;
    const rows = incoming.drafts.map(([id, draft]) => {
      const old = drafts.get(id);
      const blocked = bin.has(id) || (!old && histories.has(id));
      const versions = data => data.versions.filter(([,v])=>v.draft===id).map(([,v])=>v).sort((a,b)=>a.at-b.at);
      const left=versions(creator),right=versions(incoming);
      const equal=(a,b)=>canonical(a)===canonical(b);
      const same=old && equal(old,draft) && equal(left,right);
      const changes=[], detail=[];
      let omitted=0;
      const describe=s=>s===undefined?"无":canonical(s).slice(0,65);
      function line(value){
        if(remaining<250||detail.length>=250){omitted++;return;}
        detail.push(value.slice(0,240));remaining-=value.length;
      }
      if(old && !same){
        for(const [key,label] of [["cards","卡牌"],["images","图片"],["sounds","音效"]]){
          const a=old.pack[key]??{}, b=draft.pack[key]??{};
          if(!equal(a,b))changes.push(label+Object.keys(a).length+"→"+Object.keys(b).length);
        }
        for(const [key,label] of [["images","图片"],["sounds","音效"]]){
          const a=old.pack[key]??{},b=draft.pack[key]??{};
          for(const k of new Set([...Object.keys(a),...Object.keys(b)]))
            if(a[k]!==b[k])line(label+" "+k+" · "+(!Object.hasOwn(a,k)?"新增":!Object.hasOwn(b,k)?"移除":"内容已替换"));
        }
        const a=old.pack.cards,b=draft.pack.cards;
        // First pair identical cards (including duplicates), then stable identifiers and names.
        const from=Array(b.length).fill(-1),used=new Set();
        function pair(key){
          const queues=new Map();
          a.forEach((x,i)=>{
            if(used.has(i))return;
            const k=key(x);if(k==null)return;
            if(!queues.has(k))queues.set(k,[]);
            queues.get(k).push(i);
          });
          b.forEach((y,j)=>{
            if(from[j]!==-1)return;
            const q=queues.get(key(y));
            if(q?.length){from[j]=q.shift();used.add(from[j]);}
          });
        }
        pair(canonical);
        pair(x=>x?.id||null);
        pair(x=>x?.name||null);
        const free=a.map((_,i)=>i).filter(i=>!used.has(i));
        const fresh=from.map((i,j)=>i===-1?j:-1).filter(j=>j>=0);
        if(free.length===fresh.length)fresh.forEach((j,k)=>{
          const i=free[k],x=a[i],y=b[j];
          if(x?.id&&y?.id&&x.id!==y.id)return;
          if(x?.name&&y?.name&&x.name!==y.name)return;
          from[j]=i;used.add(i);
        });
        // A longest increasing subsequence keeps insertions/deletions from moving every later card.
        const tails=[],prev=[],stable=new Set();
        from.forEach((i,j)=>{
          if(i<0)return;
          let l=0,h=tails.length;
          while(l<h){const m=(l+h)>>1;if(from[tails[m]]<i)l=m+1;else h=m;}
          prev[j]=l?tails[l-1]:-1;tails[l]=j;
        });
        for(let j=tails.at(-1);j>=0;j=prev[j])stable.add(j);
        a.forEach((x,i)=>{if(!used.has(i))line("移除 第 "+(i+1)+" 张 "+String(x?.name??describe(x)));});
        for(let j=0;j<b.length;j++){
          const i=from[j],x=a[i],y=b[j];
          const name="第 "+(j+1)+" 张 "+String(y?.name??x?.name??"").slice(0,30);
          if(i<0){line("新增 "+name+" "+(y?.name?"":describe(y)));continue;}
          if(!stable.has(j))line("移动 第 "+(i+1)+" 张 → "+name);
          if(equal(x,y))continue;
          if(!record(x)||!record(y)){line(name+" "+describe(x)+" → "+describe(y));continue;}
          for(const k of new Set([...Object.keys(x),...Object.keys(y)]))
            if(!equal(x[k],y[k]))line(name+" · "+k+"  "+describe(x[k])+" → "+describe(y[k]));
        }
        if(!equal(left,right))changes.push("历史"+left.length+"→"+right.length);
        if(!changes.length)changes.push("作品信息");
        if(old.updated>draft.updated)changes.push("本机较新");
        const other=new Set(right.map(canonical)), common=left.filter(v=>other.has(canonical(v))).length;
        if(common<Math.min(left.length,right.length))changes.push("双方历史有差异");
        else if(!equal(old.pack,draft.pack)&&old.updated===draft.updated)changes.push("同时间内容不同");
      }
      return { id, detail:detail.join("\r\n")+(omitted?"\r\n另有 "+omitted+" 处未展开":""), diff:same?"完全相同":changes.join(" · "), name: draft.pack.name, updated: draft.updated,
        localName: old?.pack.name ?? "", localUpdated: old?.updated ?? 0,
        mode: same ? "same" : blocked ? "blocked" : old ? "conflict" : "add" };
    });
    return { creator, rows, stamp: await digestOf(creator) };
  }
  window.creatorPlan = async incoming => {
    const { creator, rows, stamp } = await inspectCreator(incoming);
    return { stamp, rows, originals:creator.drafts.map(([id,d])=>d.pack.name+" · "+id) };
  };
  window.mergeCreator = async (incoming, plan) => {
    const { creator, rows, stamp } = await inspectCreator(incoming);
    check(record(plan) && stamp === plan.stamp && Array.isArray(plan.actions));
    const modes = new Map(rows.map(row => [row.id, row.mode]));
    const source = new Map(incoming.drafts);
    const targets = new Map();
    const changes = {
      drafts: { remove: [], add: [] }, versions: { remove: [], add: [] },
      pictures: { remove: [], add: [] },
    };
    for (const { id, action } of plan.actions) {
      check(modes.has(id));
      const mode = modes.get(id);
      modes.delete(id);
      if (action === "skip") continue;
      check(action === "copy" || (action === "add" && mode === "add") ||
        (action === "replace" && mode === "conflict"));
      const draft = { ...source.get(id) };
      if (action === "copy") {
        // A second draft must not sync or publish over its original.
        draft.id = crypto.randomUUID();
        draft.pack = { ...draft.pack, name: draft.pack.name.slice(0, 29) + " 副本" };
        delete draft.ai;
        delete draft.released;
      }
      if (action === "replace") changes.drafts.remove.push(id);
      changes.drafts.add.push([draft.id, draft]);
      targets.set(id, draft.id);
    }
    check(modes.size === 0);
    if (!targets.size) return;
    const replaced = new Set(changes.drafts.remove);
    for (const [key, v] of creator.versions)
      if (replaced.has(v.draft)) changes.versions.remove.push(key);
    const existing = new Map(creator.pictures);
    const media = new Map(incoming.pictures);
    for (const [, version] of incoming.versions) {
      const draft = targets.get(version.draft);
      if (!draft) continue;
      const key = draft + "/" + String(version.at).padStart(15, "0");
      changes.versions.add.push([key, { ...version, draft }]);
      for (const refs of [version.pack.images, version.pack.sounds || {}]) {
        for (const id of Object.values(refs)) {
          const value = media.get(id);
          if (existing.has(id)) check(existing.get(id) === value);
          else {
            changes.pictures.add.push([id, value]);
            existing.set(id, value);
          }
        }
      }
    }
    // The desktop host journals both databases. Leave unrelated stores and localStorage intact.
    await stores({ creator }, ["creator"], true, changes);
  };
  window.workshopMark = async () => {
    context(["creator"]);
    const state=[localRows("creator")];
    for(const [name,owners] of Object.entries(dbs)){
      const db=await open(name);
      try{
        for(const key of Object.keys(owners).filter(k=>owners[k]==="creator")){
          const store=db.transaction(key).objectStore(key);
          const values=["drafts","bin","kept"].includes(key);
          const req=values?store.getAll():store.getAllKeys();
          const items=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
          state.push(key==="drafts"?items.map(d=>[d.id,d.updated]):items);
        }
      }finally{db.close();}
    }
    return digestOf(state);
  };
  window.transferSize=async(key,v,ids)=>{
    const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
    const local=(await window.exportProfile([key]))[key];
    const part=ids===null?v:ids.length?await window.selectedExport(key,v,ids,await digestOf(v)):null;
    const q=navigator.storage?.estimate?await navigator.storage.estimate():{};
    return [part?bytes(part):0,bytes(local),q.quota?Math.max(0,Math.floor(q.quota-q.usage)):-1];
  };
  window.reviewDigest = digestOf;
  window.profileMark = async key => digestOf((await window.exportProfile([key]))[key]);
  window.identityPlan = async v => {
    await validate({player:v},["player"]);
    const before = new Map(localRows("player"));
    return v.local.map(([key,value])=>[key,!before.has(key)?"新增":before.get(key)===value?"相同":"本机已有不同资料"]);
  };
  window.mergeIdentity = async (v, keys) => {
    await validate({player:v},["player"]);
    for (const [key,value] of v.local)
      if(keys.includes(key)) localStorage.setItem(key,value);
  };
  window.previewProfile = async (data, keys) => {
    context(keys);
    await validate(data, keys);
    const before = (await window.exportProfile(keys))[keys[0]];
    const next = data[keys[0]];
    const describe = x => {
      switch(keys[0]) {
        case "player": return x.local.filter(([k]) => seat.test(k)).length + " 个席位";
        case "creator": return x.drafts.length + " 份草稿 / " + x.versions.length + " 版历史";
        case "mods": return x.packs.length + " 个卡包 / "+(x.archives?.length||0)+" 份战役 / "+(x.copies?.length||0)+" 版历史";
        default: return x.local.length + " 项游戏设置";
      }
    };
    return describe(before) + "  →  " + describe(next);
  };
  window.importProfile = async (data, keys) => {
    context(keys);
    await validate(data, keys);
    // Each DB commits atomically. The host owns cross-DB / settings rollback.
    await stores(data, keys, true);
    for (const category of keys)
      for (const [name] of localRows(category)) localStorage.removeItem(name);
    for (const category of keys)
      for (const [name, value] of data[category].local) localStorage.setItem(name, value);
  };
})();
