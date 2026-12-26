/** Panel navigation is a presentation mode of the real routes, not another
 * inbox. This controller never reads a message or calls a remote service. */
export type CommTab="chats"|"friends"|"requests"|"rooms";
export const commTabs=["chats","friends","requests","rooms"] as const;
export type CommRoute="chats"|"people"|"rooms";
export function routeFor(t:CommTab):CommRoute{return t==="friends"||t==="requests"?"people":t;}
export interface Panel{tab:CommTab;under:string;underTab?:string;trigger:HTMLElement|null}
interface CommApi{open:(tab:CommTab,trigger?:HTMLElement|null)=>void;close:()=>void}
declare global{interface Window{MWCommunications?:CommApi}}
declare let PEOPLE_TAB:string;
declare let PEOPLE_FILTER:string;
export function createPanelController(){
  let current:Panel|null=null,layer:{close:()=>void}|null=null,closing=false;
  const subs=new Set<()=>void>();const emit=()=>subs.forEach(f=>f());
  const stop=(restore:boolean,focus:boolean)=>{
    if(!current||closing)return;
    closing=true;const prev=current;current=null;
    if(layer){window.MW3?.layer.drop(layer);layer=null;}
    if(restore)go(prev.under,prev.underTab);
    emit();closing=false;
    if(focus)requestAnimationFrame(()=>{
      const a=prev.trigger;if(a?.isConnected&&a.getClientRects().length)a.focus({preventScroll:true});
      else document.querySelector<HTMLElement>("#nav-more-btn")?.focus({preventScroll:true});
    });
  };
  const back=()=>{
    if(!current)return;
    const back=document.querySelector<HTMLButtonElement>("#msgr[data-open=true] .mback");
    if(current.tab==="chats"&&back?.getClientRects().length){back.click();requestAnimationFrame(()=>{
      document.querySelector<HTMLElement>("#msgr-list [data-peer][aria-selected=true],#msgr-list [data-peer],#comm-close")?.focus({preventScroll:true});
    });}else stop(true,true);
  };
  const open=(tab:CommTab,trigger:HTMLElement|null=null)=>{
    if(!commTabs.includes(tab))return;
    if(current?.tab===tab)return;
    const old=current,route=routeFor(tab),raw=String(S.view||"home");
    current={tab,under:old?.under??(["people","chats","rooms","settings"].includes(raw)?"home":raw),underTab:old?old.underTab:raw==="library"?String(S.tab||""):undefined,trigger:old?.trigger??trigger??(document.activeElement instanceof HTMLElement?document.activeElement:null)};
    if(tab==="requests"||tab==="friends"){PEOPLE_TAB="friends";PEOPLE_FILTER=tab==="requests"?"requests":"all";}
    if(!old){layer={close:back};window.MW3?.layer.push(layer);}
    // go() alone starts/stops the legacy route's hydration, polling and media.
    // Even friends→requests needs the same route render with the new filter.
    go(route);emit();
  };
  const watch=new MutationObserver(()=>{
    if(!current)return;
    const html=document.documentElement;
    if(html.dataset.view!==routeFor(current.tab)||html.dataset.setov==="open")stop(false,false);
  });
  watch.observe(document.documentElement,{attributes:true,attributeFilter:["data-view","data-setov"]});
  return {open,close:()=>stop(true,true),settings:()=>{stop(true,false);go("settings");},back,read:()=>current,
    subscribe(fn:()=>void){subs.add(fn);return ()=>{subs.delete(fn);};},
    destroy(){watch.disconnect();stop(false,false);subs.clear();}
  };
}
