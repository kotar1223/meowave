import { useEffect,useLayoutEffect,useMemo,useState,useSyncExternalStore, useRef,type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { commTabs,createPanelController,routeFor,type CommTab } from "./controller";
import "./communications.css";
type Store=ReturnType<typeof createPanelController>;
const names={chats:["Чаты","Chats"],friends:["Друзья","Friends"],requests:["Заявки","Requests"],rooms:["Комнаты","Rooms"]} as const;
const roomTabs=["queue","chat","members"] as const;
const rooms={queue:["Очередь","Queue"],chat:["Чат","Chat"],members:["Участники","People"]} as const;
const ro=()=>document.documentElement.lang.startsWith("en")?1:0;
const languageEvents=(f:()=>void)=>{const m=new MutationObserver(f);m.observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});return ()=>m.disconnect();};
function tabKeys(e:KeyboardEvent<HTMLButtonElement>){
  const buttons=Array.from(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(":scope > button")??[]),i=buttons.indexOf(e.currentTarget);
  if(i<0||!buttons.length)return;
  const to=e.key==="ArrowRight"?(i+1)%buttons.length:e.key==="ArrowLeft"?(i-1+buttons.length)%buttons.length:e.key==="Home"?0:e.key==="End"?buttons.length-1:null;
  if(to===null)return;e.preventDefault();buttons[to]?.click();buttons[to]?.focus();
}
function Header({store,host,tab,guest}:{store:Store;host:HTMLElement;tab:CommTab;guest:boolean}){
  const l=useSyncExternalStore(languageEvents,ro),ru=l===0;
  const [roomTab,setRoomTab]=useState<typeof roomTabs[number]>("queue");
  const roomsView=tab==="rooms";
  const roomEvents=useMemo(()=>(fn:()=>void)=>{
    const box=document.getElementById("roombody");if(!box)return ()=>{};
    const m=new MutationObserver(fn);m.observe(box,{childList:true});return ()=>m.disconnect();
  },[]);
  const room=useSyncExternalStore(roomEvents,()=>roomsView&&!!host.querySelector("#roombody .rmx-room"));
  const lastRoomTab=useRef<typeof roomTabs[number]|null>(null);
  useLayoutEffect(()=>{
    if(room){
      host.dataset.commRoomPane=roomTab;
      if(lastRoomTab.current!==roomTab){
        // Tab selection should reveal its own content below the sticky header,
        // not leave the user looking at the same playback stage. The header,
        // invite controls and stage still exist above and can be scrolled to.
        const pane=host.querySelector<HTMLElement>(roomTab==="chat"?".roomchatcol":roomTab==="members"?"#rmx-mem":"#roomnow");
        const header=host.querySelector<HTMLElement>(".comm-header-slot");
        if(roomTab==="queue")host.scrollTop=0;
        else if(pane&&header){
          const top=pane.getBoundingClientRect().top-host.getBoundingClientRect().top+host.scrollTop;
          host.scrollTop=Math.max(0,top-header.offsetHeight-8);
        }
      }
      lastRoomTab.current=roomTab;
      if(roomTab==="chat")window.dispatchEvent(new Event("mw:room-chat-visible"));
    }else lastRoomTab.current=null;
    return ()=>{delete host.dataset.commRoomPane;};
  },[host,room,roomTab]);
  return <header className="comm-chrome">
    <div className="comm-titlebar"><h2 id="comm-title">{ru?"Общение":"Communications"}</h2><button type="button" className="ic" id="comm-close" aria-label={ru?"Закрыть окно общения":"Close communications"} onClick={store.close}><span aria-hidden="true" className="material-symbols-rounded">close</span></button></div>
    <div className="comm-tabs" role="tablist" aria-label={ru?"Разделы общения":"Communication sections"}>{commTabs.map(item=><button type="button" role="tab" data-comm-tab={item} id={"comm-tab-"+item} aria-controls={guest&&item===tab?"comm-guest-panel":item==="chats"?"msgr":item==="rooms"?"roombody":"peoplebody"} key={item} aria-selected={item===tab} tabIndex={item===tab?0:-1} onKeyDown={tabKeys} onClick={()=>store.open(item)}>{names[item][l]}</button>)}</div>
    {guest&&<div className="comm-guest" id="comm-guest-panel" role="tabpanel" aria-labelledby={"comm-tab-"+tab}><b>{ru?"Нужен аккаунт Meowave":"Sign in to Meowave"}</b><p>{ru?"Здесь будут твои друзья и заявки.":"Your friends and requests will appear here."}</p><button className="btn" type="button" onClick={store.settings}>{ru?"Открыть настройки":"Open settings"}</button></div>}
    {room&&<div className="comm-room-tabs" role="tablist" aria-label={ru?"Разделы комнаты":"Room sections"}>{roomTabs.map(k=><button type="button" key={k} role="tab" data-comm-room={k} aria-controls={k==="members"?"rmx-mem":k==="chat"?"roomchat":"roomql"} aria-selected={roomTab===k} tabIndex={roomTab===k?0:-1} onKeyDown={tabKeys} onClick={()=>setRoomTab(k)}>{rooms[k][l]}</button>)}</div>}
  </header>;
}
function unread(){const b=document.getElementById("msg-badge");return !b||b.hidden?"":(b.textContent??"").trim();}
const watchUnread=(fn:()=>void)=>{const b=document.getElementById("msg-badge"),m=new MutationObserver(fn);if(b)m.observe(b,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden"]});return ()=>m.disconnect();};
export function Communications(){
  const [store,setStore]=useState<Store|null>(null);
  useEffect(()=>{const s=createPanelController();window.MWCommunications=s;setStore(s);return ()=>{delete window.MWCommunications;s.destroy();};},[]);
  return store?<Portal store={store}/>:null;
}
function Portal({store}:{store:Store}){
  const p=useSyncExternalStore(store.subscribe,store.read),l=useSyncExternalStore(languageEvents,ro);
  const unreadCount=useSyncExternalStore(watchUnread,unread);
  const accountSub=(fn:()=>void)=>{window.addEventListener("mw:focus-account",fn);return ()=>window.removeEventListener("mw:focus-account",fn);};
  const signed=useSyncExternalStore(accountSub,()=>typeof sbUser!=="undefined"&&!!sbUser);
  const launch=document.getElementById("focus-comm-trigger-host"),host=p?document.getElementById("v-"+routeFor(p.tab)):null;
  const [slot,setSlot]=useState<HTMLElement|null>(null);const lastTab=useRef<CommTab|null>(null);
  const peopleOpen=!!p&&(p.tab==="requests"||p.tab==="friends");
  const desktop=!document.documentElement.hasAttribute("data-mobile");
  const guest=peopleOpen&&!signed;
  useLayoutEffect(()=>{
    if(!p||!host){lastTab.current=null;setSlot(null);return;}
    const html=document.documentElement,under=document.getElementById("v-"+p.under),priorRole=host.getAttribute("role"),priorName=host.getAttribute("aria-labelledby");
    const inert=under?.inert??false;
    if(under&&under!==host){under.dataset.commUnder="true";under.inert=true;}
    host.dataset.commPanel="true";host.dataset.commGuest=String(guest);
    host.setAttribute("role","dialog");host.setAttribute("aria-modal","false");host.setAttribute("aria-labelledby","comm-title");
    html.dataset.focusComms=p.tab;
    const body=host.querySelector<HTMLElement>("#msgr,#peoplebody,#roombody");
    // CSS fallback for WebViews predating :has(). Mirrors only existing view
    // state, never message/session content and never triggers remote work.
    const mirrorThread=()=>{host.dataset.commThread=String(p.tab==="chats"&&body?.dataset.open==="true")};
    const threadObserver=body&&p.tab==="chats"?new MutationObserver(mirrorThread):null;
    if(body&&threadObserver)threadObserver.observe(body,{attributes:true,attributeFilter:["data-open"]});mirrorThread();
    const bodyRole=body?.getAttribute("role"),bodyName=body?.getAttribute("aria-labelledby");
    if(body&&!guest){body.setAttribute("role","tabpanel");body.setAttribute("aria-labelledby","comm-tab-"+p.tab);}
    const mount=document.createElement("div");mount.className="comm-header-slot";host.prepend(mount);setSlot(mount);
    const opening=!lastTab.current;lastTab.current=p.tab;
    const frame=requestAnimationFrame(()=>host.querySelector<HTMLElement>(opening?"#comm-close":"[data-comm-tab=\""+p.tab+"\"]")?.focus({preventScroll:true}));
    return ()=>{cancelAnimationFrame(frame);mount.remove();threadObserver?.disconnect();delete host.dataset.commThread;
      delete host.dataset.commPanel;delete host.dataset.commGuest;delete html.dataset.focusComms;
      if(under){delete under.dataset.commUnder;under.inert=inert;}
      if(body&&!guest){if(bodyRole)body.setAttribute("role",bodyRole);else body.removeAttribute("role");if(bodyName)body.setAttribute("aria-labelledby",bodyName);else body.removeAttribute("aria-labelledby");}
      if(priorRole)host.setAttribute("role",priorRole);else host.removeAttribute("role");
      if(priorName)host.setAttribute("aria-labelledby",priorName);else host.removeAttribute("aria-labelledby");
      host.removeAttribute("aria-modal");
    };
  },[p,host,guest]);
  return <>
    {launch&&createPortal(<>
      <button type="button" className="comm-launch ic" id="focus-comm-open"
        aria-label={(l?"Open communications":"Открыть общение")+(unreadCount?(l?", unread: ":", непрочитанных: ")+unreadCount:"")}
        aria-controls={p&&(!desktop||!peopleOpen)?"v-"+routeFor(p.tab):"v-chats"}
        aria-haspopup="dialog" aria-expanded={!!p&&(!desktop||!peopleOpen)}
        onClick={e=>p&&(!desktop||!peopleOpen)?store.close():store.open("chats",e.currentTarget)}>
        <span className="material-symbols-rounded" aria-hidden="true">forum</span>{unreadCount&&<span className="comm-unread">{unreadCount}</span>}
      </button>
      {desktop&&<button type="button" className="comm-launch ic" id="focus-people-open"
        title={l?"People":"Люди"} aria-label={l?"People":"Люди"} aria-controls="v-people"
        aria-haspopup="dialog" aria-expanded={peopleOpen}
        onClick={e=>peopleOpen?store.close():store.open("friends",e.currentTarget)}>
        <span className="material-symbols-rounded" aria-hidden="true">group</span>
      </button>}
    </>,launch)}
    {p&&host&&slot&&slot.parentElement===host&&createPortal(<Header store={store} host={host} guest={guest} tab={p.tab}/>,slot)}
  </>;
}
