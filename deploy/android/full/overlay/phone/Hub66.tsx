import {useEffect,useState} from "react";
import type {RoomView,Profile66,useRoom} from "../network.ts";
import {Modal} from "../components/Modal.tsx";
import {Top65} from "./Top65.tsx";
import {table,isFar} from "./table-link.ts";
import "./v66.css";
import {Queue67} from "./Lobby67.tsx";
const key="nomad:plans66";
type Plan={auto68?:number;title:string;bots66:Profile66[];people:number;expansion:boolean;oripathy?:boolean;expert?:boolean;pendingRulings?:boolean;scenario:RoomView["scenario"];fanCards:string[];targetPlayers?:number|null};
function plans():Plan[]{try{return JSON.parse(localStorage.getItem(key)||"[]")}catch{return []}}
export const bots66=(room:RoomView)=>room.seats.filter(p=>p.bot).map(p=>p.profile66||{persona:"random",difficulty:"normal"});
export function action66(op:string,data:object={}){
 window.dispatchEvent(new CustomEvent("room66",{detail:{op,...data}}))
}
export function Hub66({net,start,wait}:{net:ReturnType<typeof useRoom>;start:(plan:Plan)=>Promise<void>;wait:boolean}){
 const r=net.room,[page,show]=useState(""),[title,name]=useState(""),[saved,set]=useState(plans),[msg,hint]=useState(""),[busy,run]=useState(false);
 const host=!!r&&r.me===r.hostId&&!r.game&&!!table()&&!isFar(r.id);
 const ask=host&&r?.waiting66?.length;
 useEffect(()=>{const act=(ev:Event)=>{const data=(ev as CustomEvent).detail;
 if(data.op==="plans"||data.op==="save"){set(plans());name("");show(data.op);return}
 if(host)net.send("room66",data)
 };const tap=(ev:Event)=>hint((ev as CustomEvent).detail);
 window.addEventListener("room66",act);window.addEventListener("tap66",tap);
 return()=>{window.removeEventListener("room66",act);window.removeEventListener("tap66",tap)}},[net,host]);
 useEffect(()=>{if(!msg)return;const t=setTimeout(()=>hint(""),3600);return()=>clearTimeout(t)},[msg]);
 function keep(list:Plan[]){try{localStorage.setItem(key,JSON.stringify(list));set(list);return true}catch{hint("空间不足，未保存");return false}}
 function save(){
 if(!r||!host||!title.trim())return;
 const bots=bots66(r),label=title.trim();
 if(saved.some(p=>p.title===label)&&!confirm("覆盖同名方案？"))return;
 if(keep([{title:label,bots66:bots,auto68:r.auto68,people:r.seats.length-bots.length,expansion:r.expansion,oripathy:r.oripathy,expert:r.expert,pendingRulings:r.pendingRulings,scenario:r.scenario,fanCards:r.fanCards||[],targetPlayers:r.targetPlayers},...saved.filter(p=>p.title!==label)])){show("");hint("已保存方案 · "+label)}
 }

 return <>
 {msg&&<Top65><div className="toast66">{msg}</div></Top65>}
 {wait&&<Modal title="已提交申请" className="dossier-window social-window compact64" paged={false} onClose={()=>window.dispatchEvent(new Event("cancel67"))}><div className="social-body"><p>等待房主确认，批准后自动入座。</p><div className="row66"><button onClick={()=>window.dispatchEvent(new Event("cancel67"))}>撤回申请</button></div></div></Modal>}
 {!!ask&&r&&<Queue67 key={r.id} net={net}/>}
 {page&&<Modal title={page==="save"?"保存开局方案":"常用开局方案"} className="dossier-window social-window compact64" paged={false} onClose={()=>{if(!busy)show("")}}>
 <div className="social-body">{page==="save"&&host&&r?<><p>{r.seats.length-bots66(r).length} 位真人 · {bots66(r).length} 位人机 · 同人卡 {r.fanCards?.length||0} 张。仅保存配置，不保存玩家身份。</p>
 <div className="row66"><input placeholder="方案名称" maxLength={22} value={title} onChange={e=>name(e.target.value)}/><button disabled={!title.trim()} onClick={save}>保存方案</button></div></>:<>
 {!saved.length&&<p>在准备大厅打开「邀请朋友」，点「保存方案」即可复用开局配置。</p>}
 {saved.map(p=><div key={p.title} className="row66"><b>{p.title}</b><small>{p.expert?"感染者专家":p.oripathy?"感染者":p.expansion?"扩展版":"基础版"} · {p.people} 真人 / {p.bots66.length} 人机 · {p.fanCards.length} 张同人卡{p.auto68?" · 满 "+p.auto68+" 人自动开始":""}</small>
 <button disabled={busy} onClick={()=>{if(confirm("删除方案「"+p.title+"」？"))keep(saved.filter(v=>v!==p))}}>移除</button>
 <button disabled={busy} onClick={async()=>{run(true);try{await start(p);show("")}catch(e){hint((e as Error).message)}finally{run(false)}}}>按方案开房</button></div>)}</>}</div></Modal>}
 </>
}