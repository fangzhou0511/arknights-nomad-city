// Only the Android host compiles this adapter. A stand-in never becomes a seat owner.
// Guard the three scheduling sites independently, including acceptance of late plans.
export function withRelief(input) {
  let code = input.replaceAll("\r\n", "\n");
  const change = (before, after) => {
    if (code.split(before).length !== 2)
      throw Error("代打适配位置改变 " + before);
    code = code.replace(before, () => after);
  };
  change(
    "  function view(room: Room, playerId?: string) {",
    `
  type Absence = { since: number; started: number; active: boolean; missing: boolean; mode?: "wait" | "auto" };
  type Summary = { token: string; count: number; first: number; last: number;
    lines: string[]; delta: Record<string,number>; built:number };
  const summaries = new Map<string, Summary>();
  // Store only the four numbers for immutable slots. Avoid parsing whole games per move.
  const previousStats=new Map<string,number[]|null>();
  function slotStats(g:Room["game"]|undefined,id:string){
    const p=g?.players.find(x=>x.id===id);
    return p&&g?[g.round,p.wallet.score,p.wallet.cash,Object.keys(p.built).length]:null;
  }
  function deliver(ws: WebSocket, seat: Seat) {
    const report = summaries.get(seat.id);
    if (!report) return;
    summaries.delete(seat.id);
    if (report.token !== seat.tokenHash) return;
    const {token,...summary} = report;
    send(ws,{type:"managed-summary",summary});
  }
  function recordManaged(seat:Seat, before: NonNullable<Room["game"]>, after: NonNullable<Room["game"]>, label:string) {
    const p=before.players.find(x=>x.id===seat.id), q=after.players.find(x=>x.id===seat.id);
    if(!p || !q) return;
    let report=summaries.get(seat.id);
    if(!report || report.token!==seat.tokenHash) {
      report={token:seat.tokenHash,count:0,first:before.round,last:before.round,lines:[],delta:{},built:0};
      summaries.set(seat.id,report);
    }
    report.count++;
    report.last=before.round;
    report.built+=Object.keys(q.built).length-Object.keys(p.built).length;
    for(const k of Object.keys(q.wallet) as (keyof typeof q.wallet)[])
      report.delta[k]=(report.delta[k]||0)+q.wallet[k]-p.wallet[k];
    report.lines.push("第 "+before.round+" 回合 · "+label);
    if(report.lines.length>80) report.lines.shift();
  }
  const absent = new Map<string, Absence>();
  let watching: string | null = null;
  let resuming = false;
  function monitor(id: string | null, resume = false) {
    if (id === watching) return;
    const old = watching;
    watching = id;
    resuming = resume;
    absent.clear();
    summaries.clear();
    previousStats.clear();
    if (old) broadcast(old);
    if (id) broadcast(id);
  }
  function refreshAbsences(room: Room) {
    if (watching !== room.id) return;
    const missing = resuming;
    resuming = false;
    if (!room.game || room.ended || room.game.phase === "finished") {
      for (const [ws,c] of clients) if(c.roomId===room.id) {
        const seat=room.seats.find(s=>s.id===c.playerId);
        if(seat) deliver(ws,seat);
      }
      return absent.clear();
    }
    for (const seat of room.seats) {
      const current=absent.get(seat.id);
      if(current?.mode) {
        if(online(room.id,seat.id)) continue;
        if(current.active) {
          current.mode=undefined;
          current.since=Date.now();
          current.started=performance.now();
          continue;
        }
        absent.delete(seat.id);
      }
      if (seat.bot || (seat.id === room.hostId && !absent.get(seat.id)?.active) || online(room.id, seat.id)) {
        absent.delete(seat.id);
      } else if (!absent.has(seat.id)) {
        absent.set(seat.id, { since: Date.now(), started: performance.now(), active: false, missing });
      }
    }
  }
  function controlled(id: string, seat: Seat) {
    return seat.bot || (id === watching && absent.get(seat.id)?.active && (absent.get(seat.id)?.mode === "auto" || !online(id, seat.id)));
  }
  function view(room: Room, playerId?: string) {`,
  );
  change(
    "      hostId: room.hostId,\n      expansion: room.expansion,",
    "      hostId: room.hostId,\n      manageEnabled: !!playerId && watching === room.id,\n      expansion: room.expansion,",
  );
  change(
    "connected: seat.bot === true || online(room.id, seat.id),",
    `connected: seat.bot === true || online(room.id, seat.id),
        ...(playerId && watching === room.id && absent.has(seat.id)
          ? absent.get(seat.id)!.mode ? { managed: absent.get(seat.id)!.mode } : { missingOnResume: absent.get(seat.id)!.missing, offlineSince: absent.get(seat.id)!.since, delegated: absent.get(seat.id)!.active } : {}),`,
  );
  change(
    "    if (room)\n      for (const [ws, c] of clients)",
    "    if (room) refreshAbsences(room);\n    if (room)\n      for (const [ws, c] of clients)",
  );
  change(
    '      if (message.type === "chat") {',
    `      if (message.type === "manage" || message.type === "batch-relief") {
        const reject=(message:string)=>send(ws,{type:"error",message});
        if(!serial(client.roomId,()=>{
          const room=store.get(client.roomId);
          if(!room?.game || room.ended || room.game.phase==="finished" || room.id!==watching ||
            clients.get(ws)!==client || ws.readyState!==WebSocket.OPEN) return reject("房间状态已变化");
          const me=room.seats.find(s=>s.id===client.playerId && !s.bot);
          if(!me) return reject("席位已变化");
          if(message.type==="manage"){
            const old=absent.get(me.id);
            if(message.mode==="off" && old?.mode) {
              absent.delete(me.id);
              deliver(ws,me);
            } else if(!old && (message.mode==="auto" || message.mode==="wait")) {
              absent.set(me.id,{since:Date.now(),started:performance.now(),active:message.mode==="auto",mode:message.mode,missing:false});
            } else return reject("托管状态已变化");
          } else {
            if(room.hostId!==me.id || !Array.isArray(message.seats) || message.seats.length>room.seats.length)
              return reject("仅房主可安排缺席托管");
            let changed=0;
            for(const entry of message.seats) {
              const a=absent.get(entry?.id);
              if(!a?.missing || a.active || a.since!==entry.since || entry.id===me.id ||
                online(room.id,entry.id) || !room.seats.some(s=>!s.bot&&s.id===entry.id)) continue;
              absent.set(entry.id,{...a,active:true});
              changed++;
            }
            if(!changed) return reject("所选玩家已回来或状态已变化");
          }
          broadcast(room.id);
        })) reject("房间忙，请稍后重试");
        return;
      }
      if (message.type === "relief") {
        const reject = (message: string) => send(ws, {type:"error", message});
        const accepted = serial(client.roomId, () => {
          const room = store.get(client.roomId);
          const a = absent.get(message.seat);
          if (!room?.game || room.ended || room.game.phase === "finished" ||
              watching !== room.id || clients.get(ws) !== client || room.hostId !== client.playerId ||
              ws.readyState !== WebSocket.OPEN || message.seat === room.hostId ||
              !room.seats.some(s => s.id === message.seat && !s.bot) ||
              !a || message.since !== a.since || a.active === message.enable ||
              typeof message.enable !== "boolean" || online(room.id, message.seat))
            return reject("席位状态已变化，请重新查看在线列表");
          if (message.enable && !a.missing && performance.now() - a.started < 60000) return reject("连续离线满 60 秒才可代打");
          absent.set(message.seat,{...a,active: message.enable});
          broadcast(room.id);
        });
        if (!accepted) reject("房间忙，请稍后重试");
        return;
      }
      if (message.type === "chat") {`,
  );
  for (const name of ["room", "current"])
    change(
      "seat.bot && projectView(" + name + ".game!, seat.id).actions.length",
      "controlled(roomId, seat) && projectView(" +
        name +
        ".game!, seat.id).actions.length",
    );
  change(
    "const bot = current.seats.find((s) => s.id === playerId && s.bot);",
    "const bot = current.seats.find((s) => s.id === playerId && controlled(roomId, s));",
  );
  change(
    "          botJobs.set(roomId, job);",
    "          const lease = bot.bot ? null : absent.get(bot.id);\n          Object.assign(job, { lease, actor: bot.id });\n          botJobs.set(roomId, job);",
  );
  change(
    "if (job && job.revision !== room.revision)",
    "if (job && (job.revision !== room.revision || !validLease(roomId, job)))",
  );
  change(
    "          clients.set(ws, {",
    "          const wasDelegated = watching === room.id && absent.get(seat.id)?.active;\n          if(watching===room.id) absent.delete(seat.id);\n          clients.set(ws, {",
  );
  change(
    "          const history = chats.get(room.id);",
    '          if(watching===room.id) deliver(ws,seat);\n          if (wasDelegated) send(ws, { type: "relief-returned" });\n          const history = chats.get(room.id);',
  );
  change(
    "  function acceptBotPlan(",
    `  function validLease(roomId:string, job:any) {
    return !job.lease || (watching === roomId && job.lease === absent.get(job.actor) &&
      job.lease.active && (job.lease.mode==="auto" || !online(roomId, job.actor)));
  }
  function acceptBotPlan(`,
  );
  change(
    "        job.controller.signal.aborted ||\n        !current?.game",
    "        job.controller.signal.aborted || !validLease(roomId, job) ||\n        !current?.game",
  );
  change(
    "if (plan) bot.botMemory = plan.memory;",
    "if (!bot.bot) plan = null; // No bot memory or persona on a human seat.\n      if (plan) bot.botMemory = plan.memory;",
  );
  change(
    "    http,\n    store,\n    wsServer,",
    "    monitor,\n    http,\n    store,\n    wsServer,",
  );
  change(
    "      const before = current.game;",
    "      const managedLabel = bot.bot ? null : (plan?.action?.label || projectView(current.game,bot.id).actions[0]?.label || '行动');\n      const before = current.game;",
  );
  change(
    "            current.game!.log.slice(applied),\n          ),\n        );\n      });\n      broadcast(roomId);",
    "            current.game!.log.slice(applied),\n          ),\n        );\n      });\n      if(managedLabel) recordManaged(bot,before,current.game,managedLabel);\n      broadcast(roomId);",
  );
  change(
    '          } else if (message.type === "command") {',
    '          } else if (message.type === "command") {\n            if (watching===room.id && (absent.get(client.playerId)?.mode || clients.get(ws)!==client)) throw new RuleError("请先取消托管");',
  );
  change(
    "  let resuming = false;",
    "  let resuming = false;\n  let nextTable:{from:string;to:string}|null=null;",
  );
  change(
    "            store.save(room);\n            json(res, 201,",
    `
            if(input.branch65){
              const req=input.branch65 as {id?:string;token?:string;save?:string};
              const old=typeof req.id==="string"?store.get(req.id):null;
              const owner=old?.seats.find(p=>p.id===old.hostId);
              if(!old || !owner || typeof req.token!=="string" || !validToken(req.token,owner.tokenHash)|| typeof req.save!=="string")throw new RuleError("仅原房主可另开一局");
              const point=store.getSave(old.id,req.save);
              if(!point || point.game.players.some(p=>!old.seats.some(s=>s.id===p.id))) throw new RuleError("原存档已变化");
              const branch:Room={...old,id,revision:0,createdAt:date,updatedAt:date,game:point.game,ended:null,vote:null,voteResult:null,isPublic:false,
                seats:old.seats.map(p=>({...p,...point.seats[p.id],tokenHash:p.id===owner.id?seat.tokenHash:p.tokenHash}))};
              delete branch.undo65;delete branch.locks66;delete branch.access66;delete branch.code66;
              branch.parent66={id:old.id,at:old.createdAt,slot:point.id,round:point.round};
              store.atomic(()=>{store.save(branch);store.record(id,[snapshotRow("load",point.game)])});
              if(watching===old.id)nextTable={from:old.id,to:id};
              json(res,201,{room:view(branch,owner.id),token});return;
            }
            if(input.again) {
              const again=input.again as {id?:string;token?:string};
              const prior = typeof again.id==="string"?store.get(again.id):null;
              if(!prior?.game || (prior.game.phase!=="finished"&&!prior.ended) ||
                 !prior.seats.some(p=>p.id===prior.hostId&&typeof again.token==="string"&&validToken(again.token,p.tokenHash)))
                throw new RuleError("只能由原房主再开已结束的对局");
              for(const p of prior.seats.filter(p=>p.bot)){
                const bot=credential(p.name).seat;
                room.seats.push({...bot,ready:true,bot:true,botProfile:p.botProfile});
              }
              if(room.seats.length+prior.seats.filter(p=>!p.bot).length-1>capacity(room)) throw new RuleError("新玩法容不下原班玩家");
              if(watching===prior.id)nextTable={from:prior.id,to:room.id};
            }
            store.save(room);
            json(res, 201,`,
  );
  change(
    "    watching = id;",
    `    watching = id;
    if(nextTable && nextTable.from===old && nextTable.to===id){
      const next=store.get(id!);
      if(next)for(const [peer,c] of clients)if(c.roomId===old && c.playerId!==store.get(old!)?.hostId)
        send(peer,{type:"next-table",id,branch:!!next.game,hostId:next.hostId,mode:next.expert?"感染者专家":next.oripathy?"感染者":next.expansion?"扩展版":"基础版"});
    }
    nextTable=null;`,
  );
  change(
    "            saves: store.saves(room.id),",
    `            features65:true,
            undo65:room.undo65&&(playerId===room.hostId||room.vote?.saveId===room.undo65.id)?((u)=>({
              id:u.id,round:u.round,phase:u.phase,createdAt:u.createdAt,by:u.by,bySeat:u.bySeat,scores:u.scores,
              compare:[slotStats(room.game,playerId),slotStats(u.game,playerId)]
            }))(room.undo65):undefined,
            saves: store.saves(room.id).map(s=>{
              s={...s,locked66:!!room.locks66?.includes(s.id)} as typeof s;
              if(!room.game || (playerId!==room.hostId && room.vote?.saveId!==s.id))return s;
              const key=JSON.stringify([room.id,room.createdAt,s.id,s.createdAt,playerId]);
              if(!previousStats.has(key)){
                if(previousStats.size>=128)previousStats.clear();
                previousStats.set(key,slotStats(store.getSave(room.id,s.id)?.game,playerId));
              }
              return {...s,compare:[slotStats(room.game,playerId),previousStats.get(key)]};
            }),`,
  );
  change(
    "if(!g.actions.length&&g.decision?",
    "if(watching===room.id&&absent.get(target.id)?.mode)return; if(!g.actions.length&&g.decision?",
  );
  return code;
}
export const reliefPlugin = {
  name: "android-relief",
  enforce: "pre",
  transform(code, id) {
    return id.replaceAll("\\", "/").endsWith("/apps/server/src/server.ts")
      ? { code: withRelief(code), map: null }
      : null;
  },
};
