/** Native selects remain the trusted settings source; React displays only the
 * accessible choice sheet. Existing consumers can update select.value and ask
 * the bridge to refresh the trigger label, without creating a second store. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { lang } from "./store";
interface ChoiceRef {select:HTMLSelectElement;button:HTMLButtonElement}
interface OpenChoice extends ChoiceRef {last:boolean}
declare global { interface Window { MWChoice?: {sync:(select:HTMLSelectElement)=>void} } }
function name(select:HTMLSelectElement,option:HTMLOptionElement|undefined):string{
  if(!option)return "—";
  if(select.hasAttribute("data-choice-font")&&!option.value)return lang()==="en"?"Golos Text (default)":"Golos Text (по умолчанию)";
  return (option.textContent||"").trim();
}
function sync(ref:ChoiceRef){
  const first=ref.button.firstElementChild;
  if(first)first.textContent=name(ref.select,ref.select.selectedOptions[0]);
  ref.button.disabled=ref.select.disabled||!Array.from(ref.select.options).some(o=>!o.disabled&&!o.hidden);
}
type Install = (value:OpenChoice)=>void;
function attachTrigger(select:HTMLSelectElement,container:HTMLDialogElement,open:Install,signal:AbortSignal):ChoiceRef {
  const button=document.createElement("button"),value=document.createElement("span"),chevron=document.createElement("span");
  button.type="button";button.className="choice-trigger";
  button.dataset.choiceTrigger=select.id||select.name;
  value.id="choice-value-"+button.dataset.choiceTrigger;
  chevron.className="choice-chevron";chevron.setAttribute("aria-hidden","true");
  button.setAttribute("aria-haspopup","dialog");button.setAttribute("aria-expanded","false");
  button.setAttribute("aria-controls",container.id);button.setAttribute("aria-labelledby",(select.dataset.choice||"")+" "+value.id);
  button.append(value,chevron);select.after(button);select.hidden=true;
  const ref={select,button};
  const show=(last:boolean)=>{if(!container.open&&!button.disabled)open({...ref,last});};
  select.addEventListener("change",()=>sync(ref),{signal});
  button.addEventListener("click",()=>show(false),{signal});
  button.addEventListener("keydown",ev=>{
    if(ev.key!=="ArrowUp"&&ev.key!=="ArrowDown")return;
    ev.stopPropagation();ev.preventDefault();show(ev.key==="ArrowUp");
  },{signal});
  sync(ref);return ref;
}
function ChoiceDialog({value,box,done}:{value:OpenChoice;box:HTMLDialogElement;done:()=>void}){
  const {select,button}=value;
  const entries=useMemo(()=>Array.from(select.options).filter(o=>!o.disabled&&!o.hidden),[select]);
  const selected=entries.findIndex(o=>o.selected);
  const initial=selected>=0?selected:value.last?Math.max(0,entries.length-1):0;
  const [roving,setRoving]=useState(initial);
  const list=useRef<HTMLDivElement>(null);
  const prefix=useRef({value:"",at:0});
  function focus(index:number){
    const i=Math.max(0,Math.min(entries.length-1,index));
    setRoving(i);
    const el=list.current?.querySelector<HTMLButtonElement>('[data-choice-index="'+i+'"]');
    el?.focus({preventScroll:true});el?.scrollIntoView({block:"nearest"});
  }
  useLayoutEffect(()=>{
    const controller=new AbortController();
    const onClose=()=>{
      button.setAttribute("aria-expanded","false");
      // The owner may have closed, or the listener may have already moved
      // focus after native close. Do not steal it or target hidden content.
      const current=document.activeElement;
      if((!current||current===document.body||current===document.documentElement||box.contains(current))&&
         button.isConnected&&!button.disabled&&!button.closest("[hidden],[inert]")&&
         button.getClientRects().length&&getComputedStyle(button).visibility==="visible")button.focus({preventScroll:true});
      done();
    };
    box.addEventListener("close",onClose,{signal:controller.signal});
    box.addEventListener("click",e=>{if(e.target===box)box.close();},{signal:controller.signal});
    button.setAttribute("aria-expanded","true");
    if(!box.open)box.showModal();
    focus(initial);
    return ()=>{controller.abort();button.setAttribute("aria-expanded","false");};
  },[box,button,initial]);
  const onKey=(e:KeyboardEvent)=>{
    // Isolate modal actions from player and settings shortcuts in the app.
    e.stopPropagation();
    if(e.key==="Escape"){e.preventDefault();box.close();return;}
    const idx=entries.findIndex((_,i)=>list.current?.children[i]===document.activeElement);
    if(e.key==="Home"||e.key==="End"||e.key==="ArrowDown"||e.key==="ArrowUp"){
      e.preventDefault();
      focus(e.key==="Home"?0:e.key==="End"?entries.length-1:idx<0?(e.key==="ArrowUp"?entries.length-1:0):idx+(e.key==="ArrowDown"?1:-1));return;
    }
    if(e.key.length!==1||e.key===" "||e.altKey||e.ctrlKey||e.metaKey)return;
    const now=performance.now();e.preventDefault();
    prefix.current={value:(now-prefix.current.at<700?prefix.current.value:"")+e.key.toLocaleLowerCase(),at:now};
    const hit=entries.findIndex(o=>name(select,o).toLocaleLowerCase().startsWith(prefix.current.value));
    if(hit>=0)focus(hit);
  };
  return <div className="choice-sheet-inner" onKeyDown={onKey}>
    <header className="choice-sheet-header"><h2 id="choice-sheet-title">{document.getElementById(select.dataset.choice||"")?.textContent?.trim()}</h2>
      <button className="choice-sheet-close" type="button" data-choice-close="" aria-label={lang()==="ru"?"Закрыть":"Close"} onClick={()=>box.close()}>×</button></header>
    <div className="choice-list" role="listbox" aria-labelledby="choice-sheet-title" ref={list}>
    {entries.map((o,i)=><button type="button" key={o.value+":"+i} role="option" aria-selected={o.selected}
      tabIndex={i===roving?0:-1} data-choice-index={i} onClick={()=>{
        if(select.value!==o.value){
          select.value=o.value;
          select.dispatchEvent(new Event("input",{bubbles:true}));
          select.dispatchEvent(new Event("change",{bubbles:true}));
        }
        box.close();
      }}><span style={select.dataset.choiceFont===undefined?undefined:{fontFamily:JSON.stringify(o.value||"Golos Text")+", system-ui, sans-serif"}}>{name(select,o)}</span>
        <span className="choice-check" aria-hidden="true">✓</span></button>)}</div>
  </div>;
}
export function Choices({box,language}:{box:HTMLDialogElement;language:string}){
  const [active,setActive]=useState<OpenChoice|null>(null);
  const refs=useRef(new Map<HTMLSelectElement,ChoiceRef>());
  useEffect(()=>{
    const ctrl=new AbortController(), map=refs.current;
    for(const select of document.querySelectorAll<HTMLSelectElement>("select[data-choice]")){
      map.set(select,attachTrigger(select,box,setActive,ctrl.signal));
    }
    window.MWChoice={sync:select=>{const ref=map.get(select);if(ref)sync(ref);}};
    return ()=>{
      delete window.MWChoice;ctrl.abort();
      for(const {select,button} of map.values()){button.remove();select.hidden=false;}
      map.clear();if(box.open)box.close();
    };
  },[box]);
  useEffect(()=>{for(const entry of refs.current.values())sync(entry);},[language]);
  return active?createPortal(<ChoiceDialog value={active} box={box} done={()=>setActive(null)}/>,box):null;
}
