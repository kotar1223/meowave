import { useMemo, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { moveButton } from "./Navigation";
import { bindMobileGestures, bindCoverSwipe } from "./mobile-gestures";
import { lang } from "./store";
const names=[["lyrics","Текст","Lyrics"],["queue","Очередь","Queue"]] as const;
type Pane=typeof names[number][0]|"player";
declare function fpxTogglePane(which:"lyrics"|"queue"):void;
function select(which:"lyrics"|"queue"):void {
  fpxTogglePane(which);
  if (typeof navigator.vibrate==="function") {try {navigator.vibrate(8);} catch { /* Optional haptics. */ }}
}
function PaneTabs({shell}:{shell:HTMLElement}){
  const read=():Pane=>shell.dataset.layout==="lyrics"?(shell.dataset.pane==="queue"?"queue":"lyrics"):"player";
  const subscribe=useMemo(()=>(fn:()=>void)=>{
    const obs=new MutationObserver(fn);
    obs.observe(shell,{attributes:true,attributeFilter:["data-layout","data-pane"]});
    return ()=>obs.disconnect();
  },[shell]);
  const current=useSyncExternalStore(subscribe,read);
  useEffect(()=>{
    const cover=shell.querySelector<HTMLElement>("#fpx-cover");
    return cover?bindCoverSwipe(cover):undefined;
  },[shell]);
  return <nav id="mfp-tabs" className="mfp-tabs" role="group" aria-label={lang()==="ru"?"Панели плеера":"Player panels"}>
    {names.map(([id,ru,en])=><button type="button" data-pane={id} key={id}
      aria-pressed={current===id} aria-controls="fpx-side" title={lang()==="ru"?ru:en} aria-label={lang()==="ru"?ru:en}
      onKeyDown={e=>moveButton(e,false)} onClick={()=>select(id)}>
        <svg className="mw-player-icon" aria-hidden="true" focusable="false" width={20} height={20} viewBox="0 0 24 24"><use href={"#mw-player-"+id}/></svg>
        <span className="fpx-visually-hidden">{lang()==="ru"?ru:en}</span></button>)}
  </nav>;
}
export function MobilePlayer({frame,card,bar}:{frame:HTMLElement;card:HTMLElement;bar:HTMLElement|null}){
  const read=()=>card.querySelector<HTMLElement>(":scope > .fpx");
  const subscribe=useMemo(()=>(fn:()=>void)=>{
    const obs=new MutationObserver(fn);
    obs.observe(card,{childList:true});
    return ()=>obs.disconnect();
  },[card]);
  const shell=useSyncExternalStore(subscribe,read);
  useEffect(()=>bindMobileGestures(frame,card,bar),[frame,card,bar]);
  const host=shell?.querySelector<HTMLElement>("#fpx-pane-nav-host");
  return shell&&host?createPortal(<PaneTabs shell={shell}/>,host):null;
}
