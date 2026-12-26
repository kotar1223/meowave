import {ambientPalette,mixRgb,type RGB} from "./ambient-palette";
/** Use the existing cover palette and already decoded wallpaper. Sample once
 * per wallpaper (even for video), never fetch again or sample every frame. */
export function mountDesktopAmbient():void{
 const root=document.documentElement;
 if(root.hasAttribute("data-mobile")||root.dataset.focusAmbient)return;
 root.dataset.focusAmbient="ready";
 const canvas=document.createElement("canvas");canvas.width=canvas.height=12;
 const ctx=canvas.getContext("2d",{willReadFrequently:true});if(!ctx)return;
 let wallSource="",wallColor:RGB|null=null,wallNode:HTMLImageElement|HTMLVideoElement|null=null,queued=0,last="";
 const rawColor=(value:string):RGB|null=>{
  if(!value.trim())return null;
  try{ctx.clearRect(0,0,12,12);ctx.fillStyle="rgba(0,0,0,0)";ctx.fillStyle=value.trim();ctx.fillRect(0,0,1,1);
   const p=ctx.getImageData(0,0,1,1).data;return p[3]?[p[0]!,p[1]!,p[2]!]:null}catch{return null}
 };
 function paint(){
  queued=0;const cs=getComputedStyle(root),dark=root.dataset.theme!=="light";
  const bg=rawColor(cs.getPropertyValue("--bg"))??(dark?[14,14,18]:[246,246,248]);
  const fg=rawColor(cs.getPropertyValue("--text"))??(dark?[244,244,244]:[30,30,34]);
  const muted=rawColor(cs.getPropertyValue("--mute"))??(dark?[169,169,171]:[96,96,102]);
  let tint:RGB|null=null,strength=0;
  if(root.hasAttribute("data-wall")){tint=wallColor;strength=.23}
  else if(root.dataset.coverbg==="on"){
   const a=rawColor(cs.getPropertyValue("--focus-cover-a"))||rawColor(cs.getPropertyValue("--cv-a")),b=rawColor(cs.getPropertyValue("--focus-cover-b"))||rawColor(cs.getPropertyValue("--cv-b"));
   tint=a&&b?mixRgb(a,b,.36):a||b;
   strength=Math.max(0,Math.min(1,Number(cs.getPropertyValue("--cv-k"))||0))*.22;
  }else if(root.dataset.bg!=="off"&&root.dataset.accent&&root.dataset.accent!=="none"){tint=rawColor(cs.getPropertyValue("--accent"));strength=.09}
  const p=ambientPalette({background:bg,foreground:fg,muted,dark,tint,strength}),val=(c:RGB)=>c.join(",");
  const vars={"--focus-chrome":`rgb(${val(p.base)})`,"--focus-reading":`rgba(${val(p.base)},${p.opacity})`,
   "--focus-shell-fg":`rgb(${val(p.foreground)})`,"--focus-shell-muted":`rgb(${val(p.muted)})`,"--focus-popup-panel":`rgb(${val(p.panel)})`};
  const key=JSON.stringify(vars);if(key===last)return;last=key;for(const [k,v] of Object.entries(vars))root.style.setProperty(k,v);
 }
 function schedule(){if(!queued)queued=requestAnimationFrame(paint)}
 const sample=(node:HTMLImageElement|HTMLVideoElement,source:string)=>{
  if(node!==wallNode||source!==wallSource||!root.hasAttribute("data-wall"))return;
  try{canvas.width=canvas.height=12;ctx!.drawImage(node,0,0,12,12);const p=ctx!.getImageData(0,0,12,12).data;
   let r=0,g=0,b=0,w=0;for(let i=0;i<p.length;i+=4){const a=p[i+3]!/255;if(!a)continue;const rr=p[i]!,gg=p[i+1]!,bb=p[i+2]!;
    const weight=a*(1+(Math.max(rr,gg,bb)-Math.min(rr,gg,bb))/255);r+=rr*weight;g+=gg*weight;b+=bb*weight;w+=weight}
   if(w)wallColor=[Math.round(r/w),Math.round(g/w),Math.round(b/w)];
  }catch{wallColor=null}finally{canvas.width=canvas.height=12}schedule();
 };
 function refreshWall(){
  const node=document.querySelector<HTMLImageElement|HTMLVideoElement>("body>.app-wall img,body>.app-wall video"),source=node?.getAttribute("src")||"";
  if(node===wallNode&&source===wallSource)return;wallNode=node;wallSource=source;wallColor=null;schedule();
  if(!node||!source)return;
  if(node instanceof HTMLImageElement){if(node.complete&&node.naturalWidth)sample(node,source);else node.addEventListener("load",()=>sample(node,source),{once:true})}
  else if(node.readyState>=2)sample(node,source);else node.addEventListener("loadeddata",()=>sample(node,source),{once:true});
 }
 new MutationObserver(records=>{if(records.some(r=>r.attributeName==="data-wall"))refreshWall();schedule()}).observe(root,{attributes:true,attributeFilter:["data-theme","data-coverbg","data-wall","data-bg","data-accent"]});
 new MutationObserver(records=>{
  if(records.some(r=>(r.target instanceof Element?r.target:r.target.parentElement)?.closest("#cz-style")||[...r.addedNodes,...r.removedNodes].some(n=>n instanceof Element&&n.id==="cz-style")))schedule();
 }).observe(document.head,{childList:true,subtree:true,characterData:true});
 window.addEventListener("mw:shell-tone",schedule);window.addEventListener("mw:wall",refreshWall);refreshWall();paint();
}
