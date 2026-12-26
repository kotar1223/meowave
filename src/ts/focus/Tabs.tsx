import { useMemo, useSyncExternalStore } from "react";
import { moveButton } from "./Navigation";
import { label } from "./store";
import { libraryTabs, settingsTabs } from "./routes";
export type TabKind="library"|"settings";
/** Parent remains the real, delegated classic feature controller. Subscribing
 * only to selected state also follows a tab opened from a deep link/playlist. */
export function Tabs({host,kind}:{host:HTMLElement;kind:TabKind}){
  const read=()=>String(kind==="library" ? S.tab||"pl" : S.stab||"acc");
  const subscribe=useMemo(()=>(notify:()=>void)=>{
    const observer=new MutationObserver(notify);
    observer.observe(host,{subtree:true,attributes:true,attributeFilter:["aria-selected"]});
    host.addEventListener("click",notify);
    return ()=>{observer.disconnect();host.removeEventListener("click",notify);};
  },[host]);
  const active=useSyncExternalStore(subscribe,read);
  return <>{(kind==="library"?libraryTabs:settingsTabs).map(([id,icon,key,ru,en])=>
    <button type="button" role="tab" key={id}
      data-tab={kind==="library"?id:undefined} data-stab={kind==="settings"?id:undefined}
      aria-selected={active===id} tabIndex={active===id?0:-1}
      onKeyDown={e=>moveButton(e,true)}>
      <span className="material-symbols-rounded" aria-hidden="true">{icon}</span><span data-i18n={key}>{label(key,ru,en)}</span>
    </button>)}</>;
}
