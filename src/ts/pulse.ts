/*
 * Pulse, original open-flow light artwork for the Meowave Wave view.
 * No external music, microphone, streaming, or modification of transport.
 * Actual local-audio pulses reuse the app's existing frequency analysis.
 * In its absence the artwork only moves slowly; no synthetic beat is used.
 */
import {mountPulseLook,type PulseMotionReason} from "./pulse-look";
import {LINE_COUNT,pulseLinePath,readPulseStyle} from "./pulse-lines";
import {RIBBON_STRANDS,ribbonPath,ribbonFace} from "./pulse-ribbon";
import type {PulseStyle} from "./pulse-lines";
const SVG_NS="http://www.w3.org/2000/svg";
let gradientId=0;
const installed=new WeakMap<HTMLElement,()=>void>();
type Levels={bass:number;mid:number;high:number;lvl:number;beat:number};
// Provided by the legacy audio engine. The call is only made when its
// local audio analyser is present and the visible home uses Wave mode.
declare function audioBands(dt:number):Levels;
declare function artBgOn():boolean;
declare const renderOn:boolean;

function svg<K extends keyof SVGElementTagNameMap>(name:K,attrs:Record<string,string|number>={}):SVGElementTagNameMap[K]{
 const el=document.createElementNS(SVG_NS,name);
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;
}
// Exact approved Impulse filament geometry, authored for a 390x176 field.
function impulsePath(l:number):string{
 let path="";
 const tau=2*Math.PI;
 for(let x=-15;x<=405;x+=2){
  const u=x/390,en=Math.exp(-(((u-.5)/.25)**2));
  let y=87+18*en*Math.sin(u*tau*1.35+.3)
   +47*en*(.46+.35*Math.cos(u*tau*1.4+l*1.2))*Math.sin(u*tau*1.85+l*.64+.5);
  y+=l*8*en*Math.cos(u*tau*1.8+.3);
  path+=(x===-15?"M":"L")+x+" "+y.toFixed(2);
 }
 return path;
}

export function initPulse():void {
 const host=document.querySelector<HTMLElement>("#hero .mw-pulse-art");
 const hero=host?.closest<HTMLElement>("#hero");
 if(!host||!hero||installed.has(host))return;
 const card=host.closest<HTMLElement>(".mw-pulse-card")||hero;
 const view=hero.closest<HTMLElement>("#v-home");
 const fp=document.getElementById("fp"), settings=document.getElementById("setov");
 const onboarding=document.getElementById("ob"),app=document.getElementById("app");
 const html=document.documentElement;
 const id="mw-pulse-"+(++gradientId);
 // The semantic Wave view stays the pointer surface; the SVG never captures.
 const pointerSurface=view||card;
 const wide=matchMedia("(min-width:701px)");
 const root=svg("svg",{viewBox:"0 0 390 176",preserveAspectRatio:wide.matches?"none":"xMidYMid meet","aria-hidden":"true",focusable:"false"});
 root.classList.add("mw-pulse-svg");
 const artAspect=()=>root.setAttribute("preserveAspectRatio",wide.matches?"none":"xMidYMid meet");
 const defs=svg("defs");
 const grad=svg("linearGradient",{id:id+"-filament",x1:"0%",y1:"50%",x2:"100%",y2:"50%"});
 const offsets=[0,.14,.39,.61,.85,1],alpha=[0,.36,.86,1,.36,0];
 // Use a literal presentation color as a fallback for WebViews which do
 // not resolve CSS custom properties in an SVG presentation attribute.
 const stop=(offset:number,n:number,opacity:number,fallback="#fff")=>{
  const el=svg("stop",{offset,"stop-color":fallback,"stop-opacity":opacity});
  el.style.setProperty("stop-color",`var(--pulse-color-${n},${fallback})`);return el
 };
 offsets.forEach((v,i)=>grad.append(stop(v,i+1,alpha[i]??0)));
 const alternate=grad.cloneNode(true) as SVGLinearGradientElement;
 alternate.id=id+"-alternate";
 [...alternate.children].forEach((el,i)=>(el as SVGStopElement).style.setProperty("stop-color",`var(--pulse-color-${6-i},#fff)`));
 const mist=svg("radialGradient",{id:id+"-mist"});
 mist.append(stop(0,3,.17),stop(.45,4,.10,"#ccc"),stop(1,4,0,"#ccc"));
 const soft=svg("filter",{id:id+"-soft",x:"-35%",y:"-70%",width:"170%",height:"240%","color-interpolation-filters":"sRGB"});
 soft.append(svg("feGaussianBlur",{stdDeviation:3.4}));
 defs.append(grad,alternate,mist,soft);root.append(defs);
 const pointer=svg("g",{class:"mw-pulse-pointer"});
 const beatLayer=svg("g",{class:"mw-pulse-beat"});
 const breath=svg("g",{class:"mw-pulse-breathe",fill:"none","stroke-linecap":"round","stroke-linejoin":"round"});
 beatLayer.append(breath);pointer.append(beatLayer);root.append(pointer);
 const haze=svg("ellipse",{class:"mw-pulse-mist",cx:195,cy:87,rx:175,ry:64,fill:"url(#"+id+"-mist)"});
 const g=svg("g",{class:"mw-pulse-glow",filter:"url(#"+id+"-soft)"});
 const fibers=svg("g",{class:"mw-pulse-drift mw-pulse-drift-0"});
 const shimmer=svg("g",{class:"mw-pulse-drift mw-pulse-drift-1"});
 const core=svg("g",{class:"mw-pulse-drift mw-pulse-drift-2"});
 const normal="url(#"+id+"-filament)",other="url(#"+id+"-alternate)";
 function path(parent:SVGElement,d:string,stroke:string,width:number,opacity:number){
  parent.append(svg("path",{d,stroke,"stroke-width":width,opacity,fill:"none"}));
 }
 // Switch only artwork paths, not the renderer, transport or analyser.
 // No invisible duplicate groups or animated offscreen alternate variant.
 const paintVariant=(style:PulseStyle)=>{
  if(host.dataset.variant===style&&fibers.childElementCount)return;
  for(const layer of [g,fibers,shimmer,core])layer.replaceChildren();
  host.dataset.variant=style;
  if(style==="ribbon"){
   const face=(parent:SVGElement,a:number,b:number,fill:string,opacity:number)=>parent.append(svg("path",{class:"mw-ribbon-face",d:ribbonFace(a,b),fill,opacity,stroke:"none"}));
   // Two subtle coloured planes in the folded surface; a few bright woven
   // contours provide edge detail without dozens of blurred paths.
   face(fibers,-1,1,normal,.12);face(fibers,-1,.18,other,.13);face(shimmer,.18,1,normal,.08);
   for(let i=0;i<RIBBON_STRANDS;i++){
    const q=-1+2*i/(RIBBON_STRANDS-1),d=ribbonPath(q),edge=Math.abs(q)>.9;
    if(edge||i===5||i===10)path(g,d,normal,2.1,.26);
    path(i%2===0?fibers:shimmer,d,i%2===0?normal:other,edge?1.06:.68,edge?.87:.42);
   }
   path(core,ribbonPath(-.32),normal,1.3,.80);path(core,ribbonPath(.43),other,.9,.51);
  }else if(style==="lines"){
   for(let i=0;i<LINE_COUNT;i++){
    const d=pulseLinePath(i),q=Math.abs(2*i/(LINE_COUNT-1)-1);
    // Edge strands are finer; evenly spaced middle lines remain luminous.
    const alpha=.39+.34*(1-q),w=i%7===0?.95:.61;
    if(i%3===0)path(g,d,normal,1.3,.24);
    path(i%2===0?fibers:shimmer,d,i%2===0?normal:other,w,alpha);
   }
   path(core,pulseLinePath(14),normal,1.02,.68);
  }else{
   for(let i=0;i<20;i++){
    const d=impulsePath(-1.05+2.10*i/19);
    path(g,d,normal,1.25,.19);
    path(i%2===0?fibers:shimmer,d,i%2===0?normal:other,i%6===0?1.3:.7,i%6===0?.50:.25);
   }
   path(core,impulsePath(0),normal,1.35,.87);
  }
 };
 breath.append(haze,g,fibers,shimmer,core);
 paintVariant(readPulseStyle());host.append(root);host.setAttribute("aria-hidden","true");
 const look=mountPulseLook(host,hero,paintVariant);

 const reduce=matchMedia("(prefers-reduced-motion: reduce)");
 const fine=matchMedia("(hover:hover) and (pointer:fine)");
 const nav=navigator as Navigator&{deviceMemory?:number};
 const weak=(typeof nav.deviceMemory==="number"&&nav.deviceMemory<=2)||(nav.hardwareConcurrency>0&&nav.hardwareConcurrency<=2);
 let onScreen=true,dead=false,geometryFrame=0;
 let pointerTimer:ReturnType<typeof setTimeout>|null=null,audioTimer:ReturnType<typeof setTimeout>|null=null;
 let lastSample=0,tx=0,ty=0,ease=260;
 const flow=host.closest<HTMLElement>(".pulse-home-scroll");
 // Android WebView may expose rounded/limited RAM and CPU values. Lower
 // the work budget; never disable a visual solely on those reported hints.
 const staticOnly=()=>reduce.matches||html.hasAttribute("data-lite");
 const lowBudget=()=>weak||html.hasAttribute("data-mobile")||window.MWAura?.fps===30;
 const meterDelay=()=>weak?67:34;
 function visibleGeometry(){
  const rect=host!.getBoundingClientRect();if(!rect.width||!rect.height)return false;
  const vv=window.visualViewport,left=vv?.offsetLeft||0,top=vv?.offsetTop||0;
  const right=left+(vv?.width||innerWidth),bottom=top+(vv?.height||innerHeight);
  const clip=flow?.getBoundingClientRect();
  return Math.min(rect.right,right,clip?.right??right)-Math.max(rect.left,left,clip?.left??left)>1&&
    Math.min(rect.bottom,bottom,clip?.bottom??bottom)-Math.max(rect.top,top,clip?.top??top)>1;
 }
 const bgMode=()=>window.MWAura?.bg||html.dataset.bg||"impulse";
 const modeOff=()=>{
  const mode=bgMode();
  if(mode!=="impulse"&&mode!=="wave")return true;
  // The new foreground impulse coexists with the explicit legacy physics
  // mode. Aura/off/wallpaper are distinct user visual choices.
  return html.hasAttribute("data-wall");
 };
 const renderAllowed=()=>typeof renderOn!=="boolean"||renderOn;
 const shellVisible=()=> (!onboarding||onboarding.hidden)&&(!app||(app.getAttribute("aria-hidden")!=="true"&&app.classList.contains("ready")));
 const allow=()=>!dead&&onScreen&&!document.hidden&&shellVisible()&&renderAllowed()&&!staticOnly()&&!modeOff()&&html.dataset.hs!=="open"
  &&(!view||view.dataset.active==="true")&&fp?.dataset.open!=="true"&&settings?.dataset.open!=="true";
 function attr(k:string,value:string){
  if(host&&host.dataset[k]!==value)host.dataset[k]=value;
 }
 function energy(e:number,b:number){
  // UI telemetry values are measured only. The visual response remains small:
  // up to ~3% breathing, with brief highlight amplification.
  e=Math.max(0,Math.min(1,Number.isFinite(e)?e:0));
  b=Math.max(0,Math.min(1,Number.isFinite(b)?b:0));
  const lev=e.toFixed(3), hit=b.toFixed(3);
  if(host?.dataset.energy!==lev){
   attr("energy",lev);host?.style.setProperty("--pulse-energy",lev);
  }
  if(host?.dataset.beat!==hit){
   attr("beat",hit);host?.style.setProperty("--pulse-beat",hit);
  }
 }
 function localPlaying(){
  return typeof S==="object"&&!!S.playing&&S.current?.s==="local"&&S.current?.mode!=="empty";
 }
 function analyseAvailable(){
  if(typeof A!=="object"||!A.an||!A.data||typeof audioBands!=="function")return false;
  const audio=A.audio as (typeof A.audio&{readyState?:number})|null;
  return !!audio&&!audio.paused&&typeof audio.readyState==="number"&&audio.readyState>=2;
 }
 function sample(){
  audioTimer=null;
  if(!allow()||!localPlaying()){
   energy(0,0);lastSample=0;attr("analysis",allow()?"idle":"disabled");attr("meterSource","none");
   if(!allow())state();
   return;
  }
  if(!analyseAvailable()){
   energy(0,0);lastSample=0;attr("analysis","unavailable");attr("meterSource","none");
   audioTimer=setTimeout(sample,180);return;
  }
  const now=performance.now(),dt=lastSample?Math.min(.15,(now-lastSample)/1000):meterDelay()/1000;
  lastSample=now;
  try{
   // The existing physics renderer already reads the analyser once per
   // frame in explicit legacy Wave mode. Consume its AB values instead of
   // making a second analyser read. A cover backdrop suppresses that
   // renderer's frame, so the visible impulse then reads its local meter
   // directly (as it does in the default Impulse-only mode).
   const shared=bgMode()==="wave"&&typeof AB==="object"&&
     (typeof artBgOn!=="function"||!artBgOn())&&renderAllowed();
   const a=shared?AB:audioBands(dt);
   attr("meterSource",shared?"shared":"local");
   // Suppress a lingering decaying beat at silence; otherwise use only
   // the actual analyser's envelope, not an animation clock.
   const raw=A.data;
   const silent=raw instanceof Uint8Array&&!raw.some(value=>value!==0);
   energy(silent?0:a.lvl,silent||a.lvl<=.015?0:a.beat);attr("analysis","local");
  }catch{energy(0,0);attr("analysis","unavailable");attr("meterSource","none")}
  if(allow()&&localPlaying())audioTimer=setTimeout(sample,meterDelay());
 }
 function state(){
  onScreen=visibleGeometry();
  const moving=allow();
  look.sync();
  // Appearance is reachable both from the Wave and the Settings pane.
  // Keep the latter anchor/modal alive while its real Settings view is open.
  const settingsOpen=settings?.dataset.open==="true";
  const settingsLook=look.openedFromSettings();
  if(fp?.dataset.open==="true"||html.dataset.hs==="open"||
    (settingsOpen?!settingsLook:(settingsLook||!!(view&&view.dataset.active!=="true"))))look.close();
  attr("motion",moving?"on":"off");
  attr("playing",hero?.dataset.playing==="true"?"true":"false");
  attr("static",String(staticOnly()));attr("bgOff",String(modeOff()));
  let low=lowBudget();
  try{if(!window.MWAura)low=low||localStorage.getItem("mw.bg.fps")==="30"}catch{}
  attr("budget",low?"low":"normal");
  const reason:PulseMotionReason=reduce.matches?"reduced":html.hasAttribute("data-lite")?"lite":modeOff()?"background":!moving?"hidden":low?"low":"active";
  attr("motionReason",reason);look.setMotion(reason);
  if(!moving){
   if(pointerTimer!==null)clearTimeout(pointerTimer);pointerTimer=null;tx=ty=0;
   pointer.style.removeProperty("transform");
  }
  if(!moving||!localPlaying()){
   if(audioTimer!==null)clearTimeout(audioTimer);audioTimer=null;lastSample=0;
   energy(0,0);attr("analysis",moving?"idle":"disabled");attr("meterSource","none");
  }else if(audioTimer===null){audioTimer=setTimeout(sample,meterDelay())}
 }
 function flush(){
  pointerTimer=null;if(!allow())return;
  pointer.style.transitionDuration=ease+"ms";
  pointer.style.transform="translate("+tx.toFixed(2)+"px,"+ty.toFixed(2)+"px)";
 }
 const kick=()=>{if(pointerTimer===null&&allow())pointerTimer=setTimeout(flush,34)};
 function move(e:PointerEvent){
  if(e.pointerType==="touch"||!fine.matches||!allow())return;
  const r=pointerSurface.getBoundingClientRect();if(!r.width||!r.height)return;
  ease=260;tx=Math.max(-12,Math.min(12,(2*(e.clientX-r.left)/r.width-1)*12));
  ty=Math.max(-8,Math.min(8,(2*(e.clientY-r.top)/r.height-1)*8));kick();
 }
 function leave(){ease=400;tx=ty=0;kick()}
  const checkGeometry=()=>{if(!geometryFrame)geometryFrame=requestAnimationFrame(()=>{geometryFrame=0;state()})};
 const ob="IntersectionObserver" in window?new IntersectionObserver(checkGeometry,{threshold:[0,.03,.5,1]}):null;
 if(ob)ob.observe(host);
 // The native renderer may suspend/resume without a focus event. Geometry
 // fallback also handles old WebView intersections and keyboard resize.
 const sizeObserver=typeof ResizeObserver==="function"?new ResizeObserver(checkGeometry):null;
 sizeObserver?.observe(host);flow?.addEventListener("scroll",checkGeometry,{passive:true});
 window.addEventListener("resize",checkGeometry,{passive:true});window.addEventListener("pageshow",state);
 window.visualViewport?.addEventListener("resize",checkGeometry,{passive:true});
 window.addEventListener("mw:render-visibility",state);
 const attrs=new MutationObserver(state);
 attrs.observe(hero,{attributes:true,attributeFilter:["data-playing","data-state","data-key"]});
 const paletteCover=hero.querySelector<HTMLElement>("#pulse-current-cover");
 if(paletteCover)attrs.observe(paletteCover,{attributes:true,attributeFilter:["data-art"]});
 attrs.observe(html,{attributes:true,attributeFilter:["data-bg","data-lite","data-hs","data-wall","data-coverbg"]});
 if(view)attrs.observe(view,{attributes:true,attributeFilter:["data-active"]});
 if(fp)attrs.observe(fp,{attributes:true,attributeFilter:["data-open"]});
 if(settings)attrs.observe(settings,{attributes:true,attributeFilter:["data-open"]});
 if(onboarding)attrs.observe(onboarding,{attributes:true,attributeFilter:["hidden"]});
 if(app)attrs.observe(app,{attributes:true,attributeFilter:["aria-hidden","class"]});
 pointerSurface.addEventListener("pointermove",move,{passive:true});
 pointerSurface.addEventListener("pointerleave",leave,{passive:true});
 document.addEventListener("visibilitychange",state);
 reduce.addEventListener?.("change",state);fine.addEventListener?.("change",leave);
 wide.addEventListener?.("change",artAspect);window.addEventListener("focus",state);
 installed.set(host,()=>{
  dead=true;state();ob?.disconnect();sizeObserver?.disconnect();attrs.disconnect();look.destroy();cancelAnimationFrame(geometryFrame);
  flow?.removeEventListener("scroll",checkGeometry);window.removeEventListener("resize",checkGeometry);window.removeEventListener("pageshow",state);
  window.visualViewport?.removeEventListener("resize",checkGeometry);window.removeEventListener("mw:render-visibility",state);
  pointerSurface.removeEventListener("pointermove",move);pointerSurface.removeEventListener("pointerleave",leave);
  document.removeEventListener("visibilitychange",state);
  reduce.removeEventListener?.("change",state);fine.removeEventListener?.("change",leave);
  wide.removeEventListener?.("change",artAspect);window.removeEventListener("focus",state);
  root.remove();installed.delete(host);
 });
 energy(0,0);state();
}
export function destroyPulse():void{
 const host=document.querySelector<HTMLElement>("#hero .mw-pulse-art");
 if(host)installed.get(host)?.();
}
