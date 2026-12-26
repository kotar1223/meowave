import { useEffect, useRef, useState } from "react";
import type { Language } from "./routes";
import "./search-hint.css";

const hints:Record<Language,readonly string[]>={
  ru:["Поиск музыки","Ищи по исполнителю","Найди трек по названию","Открой свой плейлист"],
  en:["Search music","Find an artist","Search by track title","Find a playlist"],
};
/** The real input remains a single uncontrolled element so desktop shortcuts,
 * search history and Tauri paste handlers retain their existing contract.
 * No tick, polling or requestAnimationFrame in JS. CSS runs only when visible.
 */
export function SearchHint({input,flow,language}:{input:HTMLInputElement;flow:HTMLElement;language:Language}){
  const [index,setIndex]=useState(0);
  const [state,setState]=useState({visible:false,animate:false});
  const visibleRef=useRef(false);
  useEffect(()=>{
    const abort=new AbortController(),signal=abort.signal;
    const reduce=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>{
      const visible=document.visibilityState!=="hidden" && visibleRef.current && input!==document.activeElement && !input.value;
      const root=document.documentElement;
      const animate=visible && !root.hasAttribute("data-mobile") && !root.hasAttribute("data-lite") &&
        !root.hasAttribute("data-setov") && !reduce.matches && !BOOT.reduce && document.getElementById("fp")?.dataset.open!=="true";
      setState(old=>old.visible===visible&&old.animate===animate?old:{visible,animate});
      flow.style.visibility=visible?"visible":"hidden";
    };
    const screen=typeof IntersectionObserver!=="undefined"?new IntersectionObserver(es=>{
      visibleRef.current=es.some(e=>e.isIntersecting);sync();
    }):null;
    if(screen)screen.observe(flow);else visibleRef.current=true;
    for(const ev of ["focus","blur","input","change"])input.addEventListener(ev,sync,{signal});
    document.addEventListener("visibilitychange",sync,{signal});
    reduce.addEventListener("change",sync,{signal});
    const attrs=new MutationObserver(sync);
    attrs.observe(document.documentElement,{attributes:true,attributeFilter:["data-lite","data-setov","data-view"]});
    const fp=document.getElementById("fp");if(fp)attrs.observe(fp,{attributes:true,attributeFilter:["data-open"]});
    sync();
    return ()=>{abort.abort();attrs.disconnect();screen?.disconnect();flow.style.removeProperty("visibility");};
  },[input,flow]);
  if(!state.visible)return null;
  const lines=hints[language];
  const text=lines[state.animate?index%lines.length:0];
  return <><span className="search-fill-base">{text}</span>
    <span className={"search-fill-wipe focus-hint"+(state.animate?" is-running":"")}
      onAnimationIteration={()=>setIndex(i=>(i+1)%lines.length)}>{text}</span></>;
}
