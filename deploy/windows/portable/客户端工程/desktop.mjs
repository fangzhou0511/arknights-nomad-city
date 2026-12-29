// Run the unmodified Windows launcher in its game directory. The parent owns
// stdin. EOF also arrives if the window process exits without closing normally.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { networkInterfaces } from "node:os";
import { createServer } from "node:net";
import { channel } from "node:diagnostics_channel";
import { randomUUID } from "node:crypto";

import { readFileSync } from "node:fs";
function announce(http){
  const v=JSON.parse(readFileSync(resolve("package.json"),"utf8")).version;
  if(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v)) http.prependListener("request",(req,res)=>{
    if(req.url==="/api/health") res.setHeader("X-Nomad-Game",v);
  });
  return v;
}

// Installed media must match the upstream contents manifest. Keep the original
// web routes for local seats, while using the launcher's verified client mode.
async function startLocal() {
  process.argv.push("--client");
  delete process.env.NOMAD_PLATFORM_URL;
  await import(pathToFileURL(resolve("launcher.mjs")).href);
}
async function lanPlatform() {
  const {platformBuild} = await import(pathToFileURL(resolve("apps/server/src/platform-build.ts")).href);
  const platform = platformBuild(resolve("apps/web/dist"));
  return { platform, resourcePackCheck: !platform.resources };
}

// Exercise both entry points on loopback only, with an isolated database.
async function compatibility(){
  const {mkdtempSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const temp=mkdtempSync(resolve(tmpdir(),"nomad-compat-"));

  const local="127.0.0.1";
  const listen=socket=>new Promise((ok,no)=>socket.once("error",no).listen(0,local,()=>ok(socket.address().port)));
  const check=async (port,version)=>{
    const url="http://"+local+":"+port;
    const read=path=>fetch(url+path,{redirect:"error",signal:AbortSignal.timeout(3500)});
    const response=await read("/api/health");
    if(version && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version) && response.headers.get("x-nomad-game")!==version)
      throw Error("联机版本信息异常");
    const health=await response.json();
    if(health.status!=="ok"||!health.rulesVersion||!Array.isArray((await (await read("/api/lobby")).json()).rooms)||!(await read("/")).ok)
      throw Error("游戏接口不兼容");
  };
  try{
    const {createGameServer}=await import(pathToFileURL(resolve("apps/server/src/server.ts")).href);
    const app=createGameServer({...await lanPlatform(),database:resolve(temp,"lan.sqlite"),backupDirectory:resolve(temp,"lan"),
      trustProxy:false,botWorkers:1,backupRetention:7,aiDesk:resolve(temp,"desk")});
    try{
      const version=announce(app.http);
      await listen(app.http);
      const relay=createServer(s=>app.http.emit("connection",s));
      try{await check(await listen(relay),version);}finally{relay.close();}
    }finally{await app.close();}
    const reservation=createServer(),port=await listen(reservation);
    await new Promise(ok=>reservation.close(ok));
    Object.assign(process.env,{NOMAD_NO_BROWSER:"1",PORT:String(port),DATABASE_PATH:resolve(temp,"single.sqlite"),BACKUP_DIR:resolve(temp,"single")});
    await startLocal();
    try{
      await new Promise(ok=>setTimeout(ok,150));
      await check(port);
    }finally{await Promise.all(process.listeners("SIGTERM").map(stop=>stop()));}
  } finally {
    // The updater owns a unique temp folder and cleans it after this process exits.
    if (process.env.NOMAD_COMPAT_CLEANUP !== "parent") {
      await new Promise(ok=>setTimeout(ok,250));
      try{rmSync(temp,{recursive:true,force:true,maxRetries:2});}catch{console.warn("临时检查目录正在使用，稍后清理。");}
    }
  }
}
if(process.argv.includes("--compat")){
  try{await compatibility();console.log("NOMAD_COMPAT_OK");}
  catch(e){console.error(e.message);process.exitCode=1;}
}

if(!process.argv.includes("--compat")){
const lan = process.argv.includes("--lan");
const port = 3000;
process.env.NOMAD_NO_BROWSER = "1";
delete process.env.NOMAD_DESKTOP;
process.env.PORT = String(port);
process.env.DATABASE_PATH = resolve(".data/state/nomad-city.sqlite");
process.env.BACKUP_DIR = resolve("backups");

// Fail before touching SQLite if a browser game or another service owns 3000.
const probe = createServer();
await new Promise((ok, fail) => {
  probe.on("error", fail);
  probe.listen(port, "127.0.0.1", () => probe.close(ok));
});
if (!lan) await startLocal();
else {
  const ip = process.argv[process.argv.indexOf("--lan")+1];
  const adapter=()=>Object.entries(networkInterfaces()).flatMap(([name,rows])=>
    (rows||[]).filter(n=>n.address===ip&&!n.internal).map(n=>JSON.stringify([name,n.mac,n.netmask])));
  const original=adapter();
  const valid = () => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
    && original.length===1 && JSON.stringify(adapter())===JSON.stringify(original);
  if (!valid()) throw Error("所选网卡不可用");
  // Deliver the original TCP socket to the same HTTP/WebSocket handler.
  // A localhost proxy would make remote players look like the local AI desk.
  const {createGameServer}=await import(pathToFileURL(resolve("apps/server/src/server.ts")).href);
  const app=createGameServer({...await lanPlatform(),database:process.env.DATABASE_PATH,backupDirectory:process.env.BACKUP_DIR,
    trustProxy:false,botWorkers:1,backupRetention:7,aiDesk:resolve(".data/state/ai-cards")});
  announce(app.http);
  const sockets=new Set();
  let lost=false, binding=false;
  const external=createServer(socket=>{
    if(lost||stopping||!valid()){socket.destroy();return;}
    sockets.add(socket);
    socket.once("close",()=>sockets.delete(socket));
    app.http.emit("connection",socket);
  });
  const listen=(server,host)=>new Promise((ok,fail)=>{
    server.once("error",fail);
    server.listen(port,host,()=>{server.off("error",fail);ok();});
  });
  let stopping=false;
  const detach=()=>{
    if(external.listening)external.close();
    for(const s of sockets)s.destroy();
  };
  const stop=async()=>{
    if(stopping)return;
    stopping=true;detach();await app.close();
  };
  process.on("SIGTERM",stop);process.on("SIGINT",stop);
  try {await listen(app.http,"127.0.0.1");await listen(external,ip);}
  catch(e){await stop();throw e;}
  const watch=setInterval(()=>{
    if(!lost&&!valid()){lost=true;detach();console.log("NOMAD_LAN_LOST");}
  },1200);
  const {createInterface}=await import("node:readline");
  createInterface({input:process.stdin}).on("line",async line=>{
    if(line!=="REBIND"||stopping||!lost||binding||!valid())return;
    binding=true;
    try {
      await listen(external,ip);
      if(stopping||!valid()){detach();return;}
      lost=false;console.log("NOMAD_LAN_RESTORED");
    }catch{detach();}finally{binding=false;}
  });
  watch.unref();
}

const abort = new AbortController();
process.stdin.once("end", () => {
  abort.abort();
  // The bundled server installs a SIGTERM handler that drains its queues,
  // closes WebSockets, awaits pending backups and closes SQLite.
  process.emit("SIGTERM");
});
process.stdin.resume();

// Confirm ownership over the child's pipe, even if another process won the bind race.
const nonce = randomUUID();
const finished = channel("http.server.response.finish");
let owned = false;
function observed({ request, response }) {
  if (request.url === "/api/health" && request.headers["x-nomad-probe"] === nonce && response.statusCode === 200)
    owned = true;
}
finished.subscribe(observed);
for (let i = 0; i < 80 && !abort.signal.aborted; i++) {
  try {
    const response = await fetch("http://127.0.0.1:3000/api/health", {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(1000)]),
      redirect: "error",
      headers: { Connection: "close", "X-Nomad-Probe": nonce },
    });
    const info = await response.json();
    if (owned && response.ok && info.status === "ok" && info.rulesVersion) {
      console.log("NOMAD_DESKTOP_READY");
      break;
    }
  } catch {
    // The server may still be starting.
  }
  await new Promise((ok) => setTimeout(ok, 100));
}
finished.unsubscribe(observed);

}
