import { useMemo, useEffect, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { moveButton } from "./Navigation";
import { bindMobileGestures, bindCoverSwipe } from "./mobile-gestures";
import { lang } from "./store";

const names=[
  ["player","Плеер","Player"],["lyrics","Текст","Lyrics"],["queue","Очередь","Queue"]
] as const;
type Pane=typeof names[number][0];
declare function renderFP():void;
function select(which:Pane):void {
  if(which==="player")S.fpMode="stage";
  else{ S.fpMode="lyric";S.x.fpPane=which==="queue"?"queue":"lyrics"; }
  save();renderFP();
  if (typeof navigator.vibrate==="function") {
    try {navigator.vibrate(8);} catch { /* Optional haptics, e.g. sandboxed WebView. */ }
  }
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
  return <nav id="mfp-tabs" className="mfp-tabs" role="tablist"
    aria-label={lang()==="ru"?"Раздел плеера":"Player view"}
    style={{"--i":names.findIndex(([id])=>id===current)} as CSSProperties}>
    {names.map(([id,ru,en])=><button type="button" role="tab" data-pane={id} key={id}
      aria-selected={current===id} tabIndex={current===id?0:-1}
      onKeyDown={e=>moveButton(e,true)} onClick={()=>select(id)}>{lang()==="ru"?ru:en}</button>)}
    <i aria-hidden="true"/>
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
  return shell?createPortal(<PaneTabs shell={shell}/>,shell):null;
}
