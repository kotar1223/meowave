import { lazy, Suspense, useState, useEffect, useLayoutEffect, useSyncExternalStore, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { PrimaryNavigation } from "./Navigation";
import { Tabs } from "./Tabs";
import { SearchHint } from "./SearchHint";
import { Communications } from "../communications/Panel";
import { Choices } from "./ChoiceSheet";
import { MobilePlayer } from "./MobilePlayer";
import { navigate, useAccount, useRoute } from "./store";

const WidePlayer=lazy(()=>import("./DesktopNowPlaying").then(({DesktopNowPlayingIsland})=>({default:DesktopNowPlayingIsland})));
const wide=window.matchMedia("(min-width:1100px)");
const wideEvents=(notify:()=>void)=>{wide.addEventListener("change",notify);return ()=>wide.removeEventListener("change",notify);};
function DesktopPanel({host}:{host:HTMLElement}){
  const show=useSyncExternalStore(wideEvents,()=>wide.matches);
  return show?createPortal(<Suspense fallback={null}><WidePlayer/></Suspense>,host):null;
}
const MorePage=lazy(()=>import("./MorePage"));
type Fields={
  q:HTMLInputElement|null; flow:HTMLElement|null; aside:HTMLElement|null; nav:HTMLElement; more:HTMLElement; lib:HTMLElement|null; settings:HTMLElement|null;
  choice:HTMLDialogElement|null; fp:HTMLElement|null; card:HTMLElement|null; bar:HTMLElement|null;
};
function MoreSection({language}:{language:"ru"|"en"}):ReactElement {
  const {name,signedIn,chats,people}=useAccount();
  return <MorePage language={language} navigate={navigate} signedIn={signedIn}
    profileName={name} badges={{people,chats}}/>;
}
function Shell({hosts}:{hosts:Fields}):ReactElement {
  const {language,view,primary}=useRoute();
  const [moreVisited,visited]=useState(false);
  useEffect(()=>{ if(view==="more"&&!moreVisited)visited(true); },[view,moreVisited]);
  const mobile=document.documentElement.hasAttribute("data-mobile");
  useLayoutEffect(()=>{ document.documentElement.dataset.focusReady="true"; },[]);
  return <>
    {createPortal(<PrimaryNavigation current={primary}/>,hosts.nav)}
    <Communications/>
    {(view==="more"||moreVisited)&&createPortal(
      <Suspense fallback={<p role="status">{language==="ru"?"Открываем…":"Loading…"}</p>}>
        <MoreSection language={language}/></Suspense>,hosts.more)}
    {hosts.lib&&createPortal(<Tabs host={hosts.lib} kind="library"/>,hosts.lib)}
    {hosts.settings&&createPortal(<Tabs host={hosts.settings} kind="settings"/>,hosts.settings)}
    {!mobile&&hosts.aside&&<DesktopPanel host={hosts.aside}/>}
    {hosts.q&&hosts.flow&&createPortal(<SearchHint input={hosts.q} flow={hosts.flow} language={language}/>,hosts.flow)}
    {hosts.choice&&<Choices box={hosts.choice} language={language}/>}
    {mobile&&hosts.fp&&hosts.card&&<MobilePlayer frame={hosts.fp} card={hosts.card} bar={hosts.bar}/>}
  </>;
}
/** This is the only React root. Audio decoding, device IPC, lyric timing and
 * waveform animation continue outside React. A network connection is never
 * needed: Vite emits all chunks into the native application package. */
export function mountFocusShell():void {
  const rail=document.getElementById("rail");
  const nav=rail?.querySelector<HTMLElement>(".rail-group-main");
  const views=document.querySelector<HTMLElement>(".views");
  if(!rail||!nav||!views||rail.dataset.focusReact==="true")return;
  let more=document.getElementById("v-more");
  if(!more){more=document.createElement("div");more.className="view";more.id="v-more";views.append(more);}
  const aside=document.getElementById("focus-desktop-aside")||document.getElementById("focus-side");
  if(aside)aside.hidden=false;
  const hosts:Fields={nav,more,aside,q:document.querySelector<HTMLInputElement>("#q"),flow:document.getElementById("search-flow"),lib:document.getElementById("libtabs"),settings:document.getElementById("settabs"),
    choice:document.querySelector<HTMLDialogElement>("#choice-sheet"),fp:document.getElementById("fp"),card:document.getElementById("fpc"),bar:document.querySelector<HTMLElement>(".bar")};
  // Badge counters are an existing auth/social contract. Move the nodes,
  // never duplicate IDs or retain their old invisible interactive buttons.
  const compat=document.createElement("span");compat.hidden=true;compat.inert=true;
  for(const id of ["friend-badge","msg-badge"]){const el=document.getElementById(id);if(el)compat.append(el);}
  rail.append(compat);rail.querySelector(".rail-group-extra")?.remove();
  for(const host of [hosts.nav,hosts.lib,hosts.settings,hosts.choice])host?.replaceChildren();
  const rootNode=document.createElement("div");rootNode.id="focus-root";views.before(rootNode);
  // A DOM-free owner host should not consume a flex/grid slot.
  rootNode.style.display="contents";
  rail.dataset.focusReact="true";rail.dataset.stage="main";
  createRoot(rootNode).render(<Shell hosts={hosts}/>);
}
