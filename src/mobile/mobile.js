/* Meowave on phones — the behaviour half of the mobile layer (mobile.css is
   the look). Loaded after app.js and only does anything when detect.js has
   marked the page (html[data-mobile]). It reuses app.js's own globals
   (S, save, renderFP, openFP, closeFP) instead of duplicating any logic, so
   the desktop player and the phone player stay one player.

   What it adds:
   · full-screen player: two compact top toggles Lyrics / Queue — the way
     back out of the lyrics and the queue, which on a phone had none;
   · swipe down on the full-screen player closes it;
   · swipe left / right on the cover changes track;
   · swipe up on the mini player opens the full-screen player. */
(function(){
 const de=document.documentElement;
 if(!de.hasAttribute("data-mobile"))return;
 const russian=()=> (de.lang||"ru").startsWith("ru");
 const labels=()=>({player:russian()?"Плеер":"Player",lyrics:russian()?"Текст":"Lyrics",queue:russian()?"Очередь":"Queue"});
 const haptic=()=>{try{navigator.vibrate?.(8)}catch{}};

 /* ── full-screen player tabs ── */
 function setPane(which){
  if(typeof S==="undefined")return;
  try{fpxTogglePane(which)}catch{}
  syncTabs();haptic()}
 function current(){
  const x=document.querySelector("#fpc .fpx");
  if(!x||x.dataset.layout!=="lyrics")return "player";
  return x.dataset.pane==="queue"?"queue":"lyrics"}
 function syncTabs(){
  const bar=document.getElementById("mfp-tabs");if(!bar)return;
  const cur=current();
  bar.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.pane===cur)));
  bar.style.setProperty("--i",String(["player","lyrics","queue"].indexOf(cur)))}
 function ensureTabs(){
  const x=document.querySelector("#fpc .fpx");if(!x||x.querySelector("#mfp-tabs"))return;
  const bar=document.createElement("nav");
  bar.id="mfp-tabs";bar.className="mfp-tabs";bar.setAttribute("role","group");bar.setAttribute("aria-label",russian()?"Панели плеера":"Player panels");
  bar.innerHTML=["lyrics","queue"].map(p=>{
   const label=labels()[p],ic=playerIcon(p,20);
   return `<button type="button" aria-controls="fpx-side" data-pane="${p}" aria-label="${label}" title="${label}">${ic}<span class="fpx-visually-hidden">${label}</span></button>`;
  }).join("");
  bar.addEventListener("click",e=>{const b=e.target.closest("button[data-pane]");if(b)setPane(b.dataset.pane)});
  bar.addEventListener("keydown",e=>{if(!["Home","End","ArrowLeft","ArrowRight"].includes(e.key))return;
   const bs=[...bar.querySelectorAll("button")];if(!bs.includes(document.activeElement))return;
   e.preventDefault();bs[e.key==="Home"?0:e.key==="End"?bs.length-1:1-bs.indexOf(document.activeElement)]?.focus({preventScroll:true});});
  (x.querySelector("#fpx-pane-nav-host")||x).appendChild(bar);
  /* layout changes come from app.js too (tapping the cover, keyboard) */
  new MutationObserver(syncTabs).observe(x,{attributes:true,attributeFilter:["data-layout","data-pane"]});
  syncTabs();
  wireCoverSwipe()}

 /* ── gestures ── */
 function swipe(el,{onMove,onEnd,allow}){
  let sx=0,sy=0,dx=0,dy=0,axis="",on=false;
  el.addEventListener("touchstart",e=>{
   if(e.touches.length!==1||(allow&&!allow(e))){on=false;return}
   on=true;axis="";dx=dy=0;sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});
  el.addEventListener("touchmove",e=>{
   if(!on)return;
   dx=e.touches[0].clientX-sx;dy=e.touches[0].clientY-sy;
   if(!axis&&Math.hypot(dx,dy)>10)axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
   if(axis)onMove?.(axis,dx,dy,e)},{passive:true});
  const end=()=>{if(!on)return;on=false;if(axis)onEnd?.(axis,dx,dy);axis=""};
  el.addEventListener("touchend",end,{passive:true});
  el.addEventListener("touchcancel",()=>{on=false;axis="";onEnd?.("",0,0)},{passive:true})}

 const fp=document.getElementById("fp");
 /* belt and braces for overflow:clip on older WebKit: the frame never scrolls */
 fp?.addEventListener("scroll",()=>{if(fp.scrollTop||fp.scrollLeft){fp.scrollTop=0;fp.scrollLeft=0}},{passive:true});
 if(fp){
  /* Pull the player down to close it. Not from inside a scrolled list (the
     lyrics, the queue) unless it is at its top, and not from a slider. */
  const fpc=document.getElementById("fpc");
  swipe(fp,{
   allow:e=>{
    if(e.target.closest("input,.track,#mfp-tabs,.fpset,#fp-settings-popover"))return false;
    const sc=e.target.closest("#fplyr,.fpq-list,#fpq");
    return !sc||sc.scrollTop<=0},
   onMove:(axis,dx,dy)=>{
    if(axis!=="y"||dy<=0||!fpc)return;
    fpc.style.transition="none";
    fpc.style.transform=`translate3d(0,${Math.min(dy,600)*.6}px,0)`;
    fpc.style.opacity=String(Math.max(.4,1-dy/700))},
   onEnd:(axis,dx,dy)=>{
    if(!fpc)return;
    fpc.style.transition="";fpc.style.transform="";fpc.style.opacity="";
    if(axis==="y"&&dy>110){haptic();try{closeFP()}catch{}}}})}

 function wireCoverSwipe(){
  const cov=document.getElementById("fpx-cover");if(!cov||cov.dataset.mswipe)return;
  cov.dataset.mswipe="1";
  swipe(cov,{
   onMove:(axis,dx)=>{if(axis==="x")cov.style.transform=`translate3d(${dx*.35}px,0,0) rotate(${dx*.01}deg)`},
   onEnd:(axis,dx)=>{
    cov.style.transform="";
    if(axis!=="x"||Math.abs(dx)<70)return;
    haptic();document.getElementById(dx<0?"next":"prev")?.click()}})}

 /* swipe up on the mini player opens the full-screen one */
 const bar=document.querySelector(".bar");
 if(bar)swipe(bar,{
  allow:e=>!!e.target.closest("#np-open")||!e.target.closest("input,.track,button"),
  onEnd:(axis,dx,dy)=>{if(axis==="y"&&dy<-40){haptic();try{openFP()}catch{}}}});

 /* the player is (re)built by renderFP(): add the tabs whenever it appears */
 new MutationObserver(()=>{
  const words=labels();
  document.getElementById("mfp-tabs")?.setAttribute("aria-label",russian()?"Панели плеера":"Player panels");
  de.querySelectorAll("#mfp-tabs [data-pane]").forEach(b=>{const label=words[b.dataset.pane];b.setAttribute("aria-label",label);b.title=label;const txt=b.querySelector(".fpx-visually-hidden");if(txt)txt.textContent=label});
 }).observe(de,{attributes:true,attributeFilter:["lang"]});
 const fpcEl=document.getElementById("fpc");
 if(fpcEl){new MutationObserver(ensureTabs).observe(fpcEl,{childList:true});ensureTabs()}
})();
