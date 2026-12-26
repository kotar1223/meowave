import { useMemo, useSyncExternalStore } from "react";
import { currentPrimary } from "./routes";
import type { Language, Route } from "./routes";

export function navigate(route: Route): void {
  if(window.MWCommunications&&["chats","people","rooms"].includes(route)){
    window.MWCommunications.open(route==="people"?"friends":route==="rooms"?"rooms":"chats");return;
  }
  go(route);
}
export function lang(): Language { return document.documentElement.lang.startsWith("en") ? "en" : "ru"; }
export function label(key: string, ru: string, en: string): string {
  const value = typeof t === "function" ? t(key) : "";
  return value && value !== key ? value : lang() === "ru" ? ru : en;
}
const routeSnapshot = (): string => {
  const {view="home",setov} = document.documentElement.dataset;
  return [view, lang(), currentPrimary(view,setov === "open"), setov==="open"?"open":"closed"].join("|");
};
const routeEvents = (notify: () => void): (()=>void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement,{ attributes:true,attributeFilter:["data-view","data-setov","lang"] });
  return () => observer.disconnect();
};
export function useRoute() {
  const state = useSyncExternalStore(routeEvents, routeSnapshot);
  return useMemo(()=>{
    const [view,language,primary,settings]=state.split("|");
    return {view,language:language as Language,primary,settingsOpen:settings==="open"};
  },[state]);
}
export interface AccountSnapshot { signedIn:boolean; name:string; people:number; chats:number }
function badge(id:string): number {
  const el=document.getElementById(id);
  if (!el || el.hidden) return 0;
  const count=Number.parseInt(el.textContent??"",10);
  return Number.isFinite(count) && count>0 ? count : 0;
}
const accountSnapshot=():string => JSON.stringify({
  signedIn:typeof sbUser !== "undefined" && !!sbUser,
  name:typeof S === "undefined" ? "" : S.username || "",
  people:badge("friend-badge"), chats:badge("msg-badge"),
} satisfies AccountSnapshot);
const accountEvents=(notify:()=>void):(()=>void)=>{
  const mo=new MutationObserver(notify);
  for(const id of ["friend-badge","msg-badge"]){
    const el=document.getElementById(id);
    if(el)mo.observe(el,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:["hidden"]});
  }
  window.addEventListener("mw:focus-account",notify);
  window.addEventListener("focus",notify);
  return ()=>{ mo.disconnect();window.removeEventListener("mw:focus-account",notify);window.removeEventListener("focus",notify); };
};
export function useAccount(): AccountSnapshot {
  const state=useSyncExternalStore(accountEvents,accountSnapshot);
  return useMemo(()=>JSON.parse(state) as AccountSnapshot,[state]);
}
