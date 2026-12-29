import {Top65} from "./Top65.tsx";
import {useState,useEffect} from "react";
import {table} from "./table-link.ts";
import type {RoomView} from "../network.ts";
import {Modal} from "../components/Modal.tsx";
export type Ticket={key:string,id:string,base:string,from?:string,hostId?:string,mode?:string,branch?:boolean,at:number,state:string};
const storage="nomad:invites65";
const expired=(t:{at:number})=>Date.now()-t.at>300000;
function read():Ticket[]{try{return JSON.parse(sessionStorage.getItem(storage)||"[]")}catch{return []}}
export function report(t:Ticket,state:string,name:string,seat=""){
 const body=JSON.stringify({key:t.key,name:name||"朋友",state,seat});
 if(table())table()?.receipt65?.(t.base,t.id,body);
 else if(t.base===location.origin)void fetch("/api/rooms/"+t.id+"/invite-status",{method:"POST",body}).catch(()=>{});
}
type Row={key:string,room:string,state:string,name:string,seat:string,at:number};
let receipts:Row[]=[];
window.addEventListener("receipt65",e=>{
 const row=(e as CustomEvent).detail;
 receipts=[{...row,at:Date.now()},...receipts.filter(r=>r.key!==row.key)].slice(0,24);
});
export function Receipts65({room}:{room:RoomView}){
 const [,tick]=useState(0);
 useEffect(()=>{const refresh=()=>tick(x=>x+1);const id=setInterval(refresh,1000);window.addEventListener("receipt65",refresh);return()=>{clearInterval(id);window.removeEventListener("receipt65",refresh)}},[]);
 const list=receipts.filter(r=>r.room===room.id);
 if(!list.length)return null;
 return <div className="receipt65">邀请回执　{list.map(r=><span key={r.key}>{r.name} · {r.state==="已加入"?(room.seats.some(p=>p.id===r.seat&&p.connected)?"已入座":"已离开"):r.state==="已拒绝"?r.state:expired(r)?"已过期":r.state}　</span>)}</div>
}
export function Inbox65({room,name,view}:{room:RoomView|null,name:string,view:(t:Ticket)=>void}){
 const [list,set]=useState(read),[open,show]=useState(false),[notice,flash]=useState(""),[wifi,change]=useState<{room:string,address:string}|null>(null);
 const [,tick]=useState(0);
 useEffect(()=>{if(!open&&!notice&&!list.length)return;const id=setInterval(()=>tick(x=>x+1),1000);return()=>clearInterval(id)},[open,notice,list.length]);
 useEffect(()=>{
 const inbox=()=>show(true);
 const got=(e:Event)=>{
 const row=(e as CustomEvent).detail;
 const base=row.base||table()?.awayOf(row.from)?.base||location.origin;
 const t:Ticket={...row,base,key:crypto.randomUUID?.()||Math.random().toString(36).slice(2),at:Date.now(),state:"待查看"};
 set(old=>[t,...old.filter(r=>r.id!==t.id||r.base!==base)].slice(0,12));flash(t.key);
 if(t.from)report(t,t.state,name);
 };
 const network=(e:Event)=>change((e as CustomEvent).detail);
 window.addEventListener("wifi65",network);window.addEventListener("nomad-next",got);window.addEventListener("inbox65",inbox);
 return()=>{window.removeEventListener("wifi65",network);window.removeEventListener("nomad-next",got);window.removeEventListener("inbox65",inbox)};
 },[name]);
 function mark(t:Ticket,state:string,seat=""){
 set(old=>old.map(r=>r.key===t.key?{...r,state}:r));report(t,state,name,seat);
 }
 useEffect(()=>{try{sessionStorage.setItem(storage,JSON.stringify(list))}catch{}
 const t=list.find(r=>r.id===room?.id&&r.state==="已查看"&&!expired(r));
 if(t&&room?.me&&(!t.hostId||room.hostId===t.hostId))mark(t,"已加入",room.me)
 },[list,room?.id,room?.me]);
 function inspect(t:Ticket){if(expired(t))return;flash("");show(false);mark(t,"已查看");view(t)}
 const active=list.find(t=>t.key===notice&&!expired(t));
 const pending=list.filter(t=>!expired(t)&&["待查看","已查看"].includes(t.state));
 return <>
 {(wifi?.room&&wifi.room===room?.id||active||room&&pending.length>0)&&!open&&<Top65>{wifi&&wifi.room===room?.id?<div className="strip65">网络已变化 · {wifi.address||"等待连接"}{wifi.address&&<button className="inspect65" onClick={()=>{change(null);window.dispatchEvent(new Event("share65"))}}>重新分享</button>}<button className="later65" onClick={()=>change(null)}>关闭</button></div>:
 active&&!open?<div className="strip65">收到{active.branch?"分局":active.from?"再开":"房间"}邀请 · {active.id}
 <button className="inspect65" onClick={()=>inspect(active)}>查看</button><button className="later65" onClick={()=>flash("")}>稍后</button></div>:
 room&&pending.length>0&&!open?<button className="inbox65" onClick={()=>show(true)}>邀请 {pending.length}</button>:null}</Top65>}
 {open&&<Modal title="邀请收件箱" className="dossier-window social-window compact64" paged={false} onClose={()=>show(false)}>
 <div className="social-body"><small>最近 12 条 · 5 分钟内有效 · 同一房间只显示最新邀请</small>
 {!list.length&&<p>还没有收到邀请</p>}{list.map(t=><div key={t.key} className="social-line"><b>{t.id} · {t.branch?"另开一局":t.from?"再来一局":"好友邀请"}</b>
 <span>{t.mode||t.base}</span>{pending.includes(t)?<><button className="secondary-button" onClick={()=>{mark(t,"已拒绝");flash("")}}>拒绝</button><button className="primary-button" onClick={()=>inspect(t)}>查看</button></>:<span>{["已拒绝","已加入"].includes(t.state)?t.state:"已过期"}</span>}</div>)}
 </div></Modal>}
 </>
}