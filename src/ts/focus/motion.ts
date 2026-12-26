/** Focus R7: one short low-frequency transition per real route/track change.
 * No audio progress, rendering loop, DOM clones, layout animation or router.
 * Existing player/cover/physics preference gates remain authoritative. */
declare const renderOn:boolean;
type Cue={node:HTMLElement|null;attribute:string;frame:number;timer:ReturnType<typeof setTimeout>|null};
function slot(attribute:string):Cue{return {node:null,attribute,frame:0,timer:null}}
function clear(c:Cue){
 if(c.frame)cancelAnimationFrame(c.frame);if(c.timer!==null)clearTimeout(c.timer);
 c.node?.removeAttribute(c.attribute);c.node=null;c.frame=0;c.timer=null;
}
export function mountFocusMotion():()=>void {
 const html=document.documentElement,hero=document.getElementById("hero"),viewCue=slot("data-r7-enter"),trackCue=slot("data-r7-track");
 const reduce=matchMedia("(prefers-reduced-motion: reduce)");
 const nav=navigator as Navigator&{deviceMemory?:number};
 const weak=(typeof nav.deviceMemory==="number"&&nav.deviceMemory<=2)||(nav.hardwareConcurrency>0&&nav.hardwareConcurrency<=2);
 const currentTrack=()=>S.current&&S.current.mode!=="empty"?trackKey(S.current):"";
 let route=html.dataset.view||"home",track=currentTrack(),enabled=false,dead=false;
 function reconcile(){
  enabled=!dead&&!document.hidden&&(typeof renderOn!=="boolean"||renderOn)&&!reduce.matches&&!html.hasAttribute("data-lite")&&html.dataset.bg!=="off";
  html.dataset.r7Motion=enabled?"on":"off";
  html.dataset.r7MotionBudget=weak||html.hasAttribute("data-mobile")?"low":"normal";
  if(!available()){clear(viewCue);clear(trackCue)}
 }
 function available(){return enabled&&!html.hasAttribute("data-focus-comms")&&html.dataset.setov!=="open"&&document.getElementById("fp")?.dataset.open!=="true"}
 function cue(c:Cue,node:HTMLElement|null){
  clear(c);if(!node||!available())return;
  c.node=node;c.frame=requestAnimationFrame(()=>{
   c.frame=0;if(!available()||c.node!==node||!node.isConnected){clear(c);return}
   node.setAttribute(c.attribute,"true");
   // A bounded fallback only; animation completion never holds navigation.
   c.timer=setTimeout(()=>clear(c),weak?180:280);
  });
 }
 function routeChanged(){
  reconcile();const next=html.dataset.view||"home";if(next===route)return;
  route=next;clear(trackCue);cue(viewCue,document.getElementById("v-"+route));
 }
 const attrs=new MutationObserver(routeChanged);attrs.observe(html,{attributes:true,attributeFilter:["data-view","data-lite","data-bg","data-focus-comms","data-setov"]});
 const trackObs=hero?new MutationObserver(()=>{
  const next=currentTrack();if(next===track)return;track=next;
  if(next&&route==="home"&&hero.dataset.state!=="idle")cue(trackCue,hero);
 }):null;
 if(hero&&trackObs)trackObs.observe(hero,{attributes:true,attributeFilter:["data-key"]});
 const player=document.getElementById("fp"),playerObs=player?new MutationObserver(reconcile):null;if(player&&playerObs)playerObs.observe(player,{attributes:true,attributeFilter:["data-open"]});
 const visibility=()=>reconcile();document.addEventListener("visibilitychange",visibility);window.addEventListener("mw:render-visibility",visibility);
 reduce.addEventListener?.("change",visibility);reconcile();
 return ()=>{dead=true;clear(viewCue);clear(trackCue);attrs.disconnect();trackObs?.disconnect();playerObs?.disconnect();document.removeEventListener("visibilitychange",visibility);window.removeEventListener("mw:render-visibility",visibility);reduce.removeEventListener?.("change",visibility);delete html.dataset.r7Motion;delete html.dataset.r7MotionBudget;}
}
