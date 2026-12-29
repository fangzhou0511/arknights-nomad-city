import {useLayoutEffect,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
// Native modal dialogs make their siblings inert. Keep non-blocking actions on the active layer.
export function Top65({children}:{children:ReactNode}){
 const [target,set]=useState<Element>(document.body);
 useLayoutEffect(()=>{
   const refresh=()=>{
     const active=document.elementsFromPoint(innerWidth/2,innerHeight/2).map(el=>el.closest("dialog[open]")).find(Boolean);
     set(active??[...document.querySelectorAll("dialog[open]")].at(-1)??document.body);
   };
   const observer=new MutationObserver(refresh);
   observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["open"]});
   refresh();
   return()=>observer.disconnect();
 },[]);
 return createPortal(children,target);
}