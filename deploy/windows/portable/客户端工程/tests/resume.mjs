// Exercise the embedded homepage script against controlled seat and room responses.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script = readFileSync(new URL('../resume.js', import.meta.url), 'utf8');
const local = 'http://127.0.0.1:3000';
async function home(origin, rooms, visits={}, broken=0, pin="", delayKeys=false) {
  let start, button, path, fail = false, writeError=false;
  const requests = [], win = {addEventListener:(name,cb)=>{win[name]=cb;}}, keys = [...rooms.keys()].map(id => 'nomad:seat:' + id);
  let more, dialog;
  const row = {isConnected:true, closest:() => true, append:el => {if(el.className==='desktop-recent')more=el; else button = el;}};
  const document = {
    addEventListener:(_, fn) => {start = fn;},
    getElementById:() => null,
    head:{append(){}}, body:{append(el){dialog=el;}},
    querySelector:selector => selector === '.desktop-resume' ? button : selector === '.desktop-recent' ? more : row,
    createElement:() => ({
      isConnected:true,style:{},
      append(...children){this.children = [...(this.children || []),...children];},showModal(){},close(){this.onclose();},
      remove(){this.isConnected = false; if(button===this)button = null;}
    })
  };
  let extra=null,pinned=pin, stored=JSON.stringify(Object.fromEntries(Object.entries(visits).map(([id,v])=>[id,typeof v==='number'?{at:v,key:id+'-created'}:v])));
  runInNewContext(script, {
    document, window:win, top:win, location:{origin,pathname:'/',assign:url=>win.desktopChecked(Number(url.split('/').pop()),true)},
    AbortController, AbortSignal, setTimeout, clearTimeout,
    localStorage:{removeItem:()=>{pinned='';},setItem:(k,v)=>{if(k==='desktop:visits:1')stored=v;else if(writeError)throw Error("no space");else if(k==="desktop:pins:2")extra=v;else pinned=v;},length:keys.length,key:i => keys[i],getItem:key => key==='desktop:pins:2'?extra:key==='desktop:pin:1' ? pinned : key==='desktop:visits:1' ? stored : keys.includes(key) ? 'fixture' : null},
    MutationObserver:class {observe(){}},
    history:{pushState:(_, __, url) => {path = url;}},
    PopStateEvent:class {}, dispatchEvent(){},
    fetch:async (url, options) => {
      assert.equal(url,'/api/games');
      const {seats} = JSON.parse(options.body);
      requests.push(seats.length);
      if(requests.length===broken)throw Error('timeout');
      return {ok:!fail, json:async () => ({games:seats.map(s => rooms.get(s.id)).filter(Boolean)})};
    }
  });
  if(!delayKeys)win.desktopNotes?.({},Object.fromEntries([...rooms.keys()].map(id=>[id,id+'-created'])));
  start?.();
  await new Promise(resolve => setImmediate(resolve));
  return {requests,win,failWrite:v=>{writeError=v;},records:()=>JSON.parse(stored),pin:()=>pinned, recent:()=>{more.onclick();return dialog.children;}, button:() => button, path:() => path, offline:value => {fail=value;}};
}
const rooms = new Map();
for(let i=1; i<=24; i++) {
  const id = String(i).padStart(6,'0');
  rooms.set(id,{id, phase:'play', updatedAt:new Date(2026,0,i).toISOString(), round:4, rounds:8, entrepreneur:'agnes'});
}
rooms.get('000024').ended = true;
rooms.get('000023').phase = 'lobby';
rooms.get('000022').phase = 'finished';
const guest = await home('http://192.168.1.10:3000', rooms);
assert.deepEqual(guest.requests, []);
assert.equal((await home(local,rooms,{},0,'000024-created')).pin(),'');
assert.equal((await home(local,rooms,{},0,'000002-older')).pin(),'');
assert.equal((await home(local,rooms,{},0,'000002')).pin(),'000002-created');
assert.equal((await home(local,rooms,{},1,'000002-created')).pin(),'000002-created');
assert.equal((await home(local,rooms,{},0,'999999-created')).pin(),'');
const missed=await home(local,rooms,{},1,'000002-created');
assert.match(missed.button().textContent,/固定局.*重试/);
assert.match(missed.recent()[2].textContent,/000021/);
missed.button().onclick();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(missed.path(),undefined);
assert.match(missed.button().title,/000002/);
const ordinary=await home(local,rooms,{'000002':6000},1);
assert.match(ordinary.button().textContent,/上局待核对/);
assert.match(ordinary.recent()[2].textContent,/000021/);
ordinary.button().onclick();
await new Promise(resolve=>setImmediate(resolve));
assert.match(ordinary.button().title,/000002/);
assert.equal(ordinary.path(),undefined);
const partial=await home(local,rooms,{'000021':5000},2);
assert.match(partial.button().title,/000021/);
assert.ok((await home(local,rooms,{},1)).button());
assert.deepEqual((await home(local,rooms,{'000020':1,'000018':2,'000019':3})).requests,[20]);
const changed=await home(local,rooms,{'000003':1000},0,'000003-created');
const old=changed.recent();
changed.win.desktopNotes({},Object.fromEntries([...rooms.keys()].map(id=>[id,id==='000003'?id+'-new':id+'-created'])));
await old[2].onclick();
await old[3].children[0].onclick();
assert.equal(changed.path(),undefined);
assert.notEqual(changed.pin(),'000003-new');
const storage=await home(local,rooms);
for(const expected of ['000021-created','']){
 const entry=storage.recent(), toggle=entry[3].children[0];
 storage.failWrite(true);await toggle.onclick();
 assert.match(entry[0].textContent,/保存失败/);assert.equal(toggle.disabled,false);
 storage.failWrite(false);await toggle.onclick();await new Promise(r=>setImmediate(r));
 assert.equal(storage.pin(),expected);
}
const preferred = await home(local,rooms,{'000003':2000,'000010':1000});
assert.match(preferred.button().title,/000003.*本人进入/);
preferred.win.desktopNotes({'000003':'朋友局'});
const entries=preferred.recent();
assert.equal(entries.length,8);
assert.match(entries[2].textContent,/4 \/ 8.*艾格尼丝.*\n本人进入.*朋友局/);
assert.match(entries[6].textContent,/最后更新/);
entries[5].children[0].onclick();
await new Promise(resolve=>setImmediate(resolve));
assert.match(preferred.button().title,/000010/);
assert.equal(preferred.recent()[3].children[0].textContent,'取消固定');
const multi=await home(local,rooms,{'000003':2000,'000010':1000},0,'000003-created');
await multi.recent()[5].children[0].onclick();await new Promise(r=>setImmediate(r));
assert.equal(multi.pin(),'000003-created');
await multi.recent()[5].children[2].onclick();await new Promise(r=>setImmediate(r));
assert.equal(multi.pin(),'000010-created');
await multi.recent()[3].children[4].onclick();await new Promise(r=>setImmediate(r));
assert.equal(multi.pin(),'000003-created');
preferred.win.desktopSetPrivacy(1);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(preferred.button().title,'继续上局');
assert.equal(preferred.button().children.length,1);
preferred.win.desktopSetPrivacy(2);
assert.equal(preferred.button(),null);
const page = await home(local, rooms);
assert.deepEqual(page.requests, [20,4]);
assert.match(page.button().title, /000021.*4 \/ 8.*艾格尼丝/);
page.offline(true);
await page.button().onclick();
assert.equal(page.path(),undefined);
assert.equal(page.button().disabled,false);
page.offline(false);
rooms.delete('000021');
await page.button().onclick();
assert.equal(page.path(),undefined);
assert.match(page.button().title, /000020/);
await page.button().onclick();
assert.equal(page.path(),'/room/000020');
console.log('PASS guest isolation, pagination, finished/lobby/ended, role, retry, stale seat, fallback and resume');

const subset=new Map([...rooms].slice(0,10));
for (const auto of [false,true]) {
 const retry=await home(local,subset,{},1);
 assert.match(retry.button().textContent,/重试/);
 if(auto) retry.win.online(); else retry.button().onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(retry.button().title,/000010/);
}
assert.equal((await home(local,new Map())).button(),undefined);

const late=await home(local,subset,{'000002':8},0,'000001-created',true);
assert.equal(late.button().disabled,true);
assert.deepEqual(late.requests,[]);
late.win.desktopNotes({},Object.fromEntries([...subset.keys()].map(id=>[id,id+'-created'])));
await new Promise(resolve=>setImmediate(resolve));
assert.match(late.button().title,/000001/);
assert.deepEqual(late.requests,[10]);

const reused=await home(local,subset,{'000002':{at:980,key:'000002-older'},'000003':300,'999999':899},0,'000002-older');
assert.match(reused.button().title,/000003/);
assert.deepEqual(Object.keys(reused.records()),['000003']);

const modTest=await home(local,new Map([['000003',{...subset.get('000003'),entrepreneur:'fan-m0123456789abcdef-user'}]]));
assert.match(modTest.button().title,/自定义企业家/);
modTest.win.desktopNotes({},undefined,{'fan-m0123456789abcdef-user':'测试企业家'});
assert.match(modTest.recent()[2].textContent,/测试企业家/);

for(let i=0;i<200;i++){
 const repeated=await home(local,subset,{'000002':8});
 await repeated.button().onclick();
 assert.equal(repeated.path(),'/room/000002');
}
console.log("PASS 200 homepage resumes with synthetic seats");
