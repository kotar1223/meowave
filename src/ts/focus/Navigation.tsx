import { routes, routeLabels } from "./routes";
import { label,navigate,useAccount } from "./store";
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import type { PrimaryRoute } from "./routes";

/** Arrow keys complement normal Tab/Enter; leave unhandled keys alone. */
export function moveButton(event: KeyboardEvent<HTMLButtonElement>, select: boolean): void {
  const {key,currentTarget}=event;
  const delta=key==="ArrowRight"||key==="ArrowDown"?1:key==="ArrowLeft"||key==="ArrowUp"?-1:0;
  if(!delta && key!=="Home" && key!=="End")return;
  const buttons=Array.from(currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(":scope > button:not([hidden]):not([disabled])")??[]);
  const at=buttons.indexOf(currentTarget);
  if(at<0||!buttons.length)return;
  const next=buttons[key==="Home"?0:key==="End"?buttons.length-1:(at+delta+buttons.length)%buttons.length];
  if(!next)return;
  event.preventDefault();
  next.focus({preventScroll:true});
  if(select)next.click();
}
export function PrimaryNavigation({current}:{current:string|undefined}){
  const selected=useRef<HTMLButtonElement|null>(null);
  const language=document.documentElement.lang;
  const {signedIn,people,chats}=useAccount();
  useLayoutEffect(()=>{
    const button=selected.current,rail=button?.closest<HTMLElement>("#rail");
    if(!rail||!button)return;
    let active=true,frame=0;
    const paint=()=>{
      if(!active)return;
      const r=rail.getBoundingClientRect(),b=button.getBoundingClientRect();
      if(b.width<=0||b.height<=0){rail.classList.remove("pill-on");return;}
      const dx=b.left-r.left+rail.scrollLeft-rail.clientLeft,dy=b.top-r.top+rail.scrollTop-rail.clientTop;
      for(const [name,value] of [["--rx",dx],["--ry",dy],["--rw",b.width],["--rh",b.height]] as const){
        rail.style.setProperty(name,value.toFixed(2)+"px");
      }
      rail.classList.add("pill-on");rail.dataset.focusPillReady="true";
    };
    const update=()=>{ cancelAnimationFrame(frame);frame=requestAnimationFrame(paint); };
    const obs=typeof ResizeObserver==="function"?new ResizeObserver(update):null;
    obs?.observe(button);obs?.observe(rail);paint();
    window.addEventListener("resize",update,{passive:true});
    document.fonts?.ready.then(()=>{if(active)update();});
    return ()=>{active=false;delete rail.dataset.focusPillReady;cancelAnimationFrame(frame);obs?.disconnect();window.removeEventListener("resize",update);};
  },[current,language]);
  return <>{routes.map(route=>{
    const [icon,key,ru,en]=routeLabels[route];
    const unread=route==="more"&&signedIn&&(people>0||chats>0);
    const notice=unread?(language.startsWith("ru")? `${label(key,ru,en)}. Чаты: ${chats}. Люди: ${people}`:`${label(key,ru,en)}. Chats: ${chats}. People: ${people}`):undefined;
    return <button type="button" className={"navbtn"+(route==="more"?" navbtn-more":"")}
      id={route==="more"?"nav-more-btn":undefined} key={route} ref={current===route?selected:undefined} data-nav={route}
      data-focus-route={route} aria-current={current===route?"true":"false"} aria-label={notice}
      onKeyDown={e=>moveButton(e,false)} onClick={()=>navigate(route as PrimaryRoute)}>
      <span className="nav-icon-box"><span className="material-symbols-rounded" aria-hidden="true">{icon}</span>{unread&&<span className="focus-more-notice" aria-hidden="true"/>}</span>
      <span data-i18n={key}>{label(key,ru,en)}</span>
    </button>;
  })}</>;
}
