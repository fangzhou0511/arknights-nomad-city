import assert from 'node:assert/strict';
globalThis.window=globalThis.top=globalThis;
globalThis.document={title:'local-transfer'};
globalThis.location={origin:'http://127.0.0.1:3000'};
await import('../transfer.js');
let data={player:{local:[["nomad:nickname","original"]]}};
window.exportProfile=async()=>structuredClone(data);
const before=await profileMark('player');
assert.equal(before,await reviewDigest(data.player));
data.player.local[0][1]="changed";
assert.notEqual(before,await profileMark('player'));

const groups=names=>({packs:[],local:[['nomad:diy:1',JSON.stringify(names.map(name=>({format:'nomad-diy/1',name,cards:[]})))]]});
data={mods:groups(Array.from({length:32},(_,i)=>"G"+i))};
const plan=await modPlan(groups(['new','G2']));
assert.equal(plan.groups,32);
assert.deepEqual(plan.addedGroups,['nomad:diy:1#0']);

const work=cards=>({local:[],drafts:[['a',{id:'a',updated:1,pack:{cards:cards.map(name=>typeof name==="string"?{name}:name),name:'demo',images:{},format:'nomad-diy/2'}}]],bin:[],kept:[],versions:[],pictures:[]});
async function compare(a,b){data={creator:work(a)};return (await creatorPlan(work(b))).rows[0].detail;}
assert.match(await compare(['A','B','C'],['X','A','B','C']),/^新增 [^\r\n]+$/);
assert.match(await compare(['A','B','C'],['C','A','B']),/^移动 [^\r\n]+$/);
assert.match(await compare(['A','A','B'],['A','B']),/^移除 [^\r\n]+$/);
assert.match(await compare([{id:1,name:'A'}],[{id:1,name:'Z'}]),/name/);
console.log("C85-C87 OK");
