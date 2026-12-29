// Use the packaged LAN watch code with synthetic adapters and an in-memory TCP listener.
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
const src=readFileSync(new URL("../desktop.mjs",import.meta.url),"utf8");
const ip="192.168.1.7", adapter={address:ip,netmask:"255.255.255.0",mac:"fixture"};
let links={wifi:[adapter]},watch,command,accept,external,closed=0,local=true;
const log=[];
const fake={http:{emit(){},once(){},off(){},listen(p,addr,done){assert.equal(addr,'127.0.0.1');done();}},close(){local=false;}};
const patch=src.slice(src.indexOf("  const adapter="),src.indexOf("  // Deliver"))+
 src.slice(src.indexOf("  const sockets="),src.indexOf("  watch.unref();")).replace('const {createInterface}=await import("node:readline");','');
await runInNewContext("(async()=>{"+patch+"})()",{
 ip,port:3000,app:fake,networkInterfaces:()=>links,process:{on(){}},console:{log:v=>log.push(v)},
 setInterval:fn=>{watch=fn;},createInterface:()=>({on:(_,fn)=>{command=fn;}}),
 createServer:cb=>{accept=cb;return external={once(){},off(){},listen(p,addr,done){assert.equal(addr,ip);this.listening=true;done();},close(){this.listening=false;}};}
});

accept({once(){},destroy(){closed++;}});
links={};watch();assert.equal(external.listening,false);assert.equal(closed,1);assert(local);
links={other:[adapter]};await command("REBIND");assert.equal(external.listening,false);
links={wifi:[{...adapter,address:"192.168.1.8"}]};await command("REBIND");assert.equal(external.listening,false);
links={wifi:[adapter]};watch();assert.equal(external.listening,false);
await command("REBIND");assert(external.listening && local);
assert.deepEqual(log,["NOMAD_LAN_LOST","NOMAD_LAN_RESTORED"]);
console.log("PASS simulated disconnect, local service retained, NIC/IP mismatch and wake rebind");

for(let i=0;i<500;i++){
 links={};watch();assert(!external.listening&&local);
 links={wifi:[adapter]};await command('REBIND');assert(external.listening&&local);
}
assert.equal(log.length,1002);
console.log('PASS 500 simulated LAN reconnects');
