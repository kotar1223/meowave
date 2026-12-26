/** Android swipe/drag handling belongs to the underlying stable element.
 * Abortable, passive listeners leave native scrolling and the seek controls alone.
 * Never mirror pointer position or player progress into React state. */
type Axis="x"|"y"|"";
interface Drag {
  allow?:(e:TouchEvent)=>boolean;
  move?:(axis:Axis,dx:number,dy:number)=>void;
  end?:(axis:Axis,dx:number,dy:number)=>void;
}
function matches(e:TouchEvent,selector:string):Element|null {
  return e.target instanceof Element?e.target.closest(selector):null;
}
function onSwipe(el:HTMLElement,drag:Drag,signal:AbortSignal):void {
  let x=0,y=0,dx=0,dy=0,axis:Axis="",active=false;
  const cancel=()=>{
    if(active)drag.end?.("",0,0);
    active=false;axis="";
  };
  const options={passive:true,signal};
  el.addEventListener("touchstart",(e)=>{
    const point=e.touches[0];
    if(e.touches.length!==1||!point||drag.allow?.(e)===false){cancel();return;}
    x=point.clientX;y=point.clientY;dx=0;dy=0;axis="";active=true;
  },options);
  el.addEventListener("touchmove",(e)=>{
    const point=e.touches[0];
    if(!active)return;
    if(e.touches.length!==1||!point){cancel();return;}
    dx=point.clientX-x;dy=point.clientY-y;
    if(!axis&&Math.hypot(dx,dy)>10)axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
    if(axis)drag.move?.(axis,dx,dy);
  },options);
  el.addEventListener("touchend",()=>{
    if(!active)return;
    if(axis)drag.end?.(axis,dx,dy);
    active=false;axis="";
  },options);
  el.addEventListener("touchcancel",cancel,options);
}
declare function openFP():void;
export function bindMobileGestures(frame:HTMLElement,card:HTMLElement,bar:HTMLElement|null):()=>void {
  const life=new AbortController();
  const signal=life.signal;
  frame.addEventListener("scroll",()=>{
    if(frame.scrollTop||frame.scrollLeft)frame.scrollTop=frame.scrollLeft=0;
  },{passive:true,signal});
  const clear=()=>{ card.style.transition="";card.style.transform="";card.style.opacity=""; };
  onSwipe(frame,{
    allow:e=> !matches(e,"input,button,[role=button],.track,#mfp-tabs,.fpset,#fp-settings-popover") &&
      (matches(e,"#fplyr,.fpq-list,#fpq")?.scrollTop??0)<=0,
    move:(axis,_x,y)=>{
      if(axis!=="y"||y<=0){clear();return;}
      card.style.transition="none";
      card.style.transform="translate3d(0,"+Math.min(y,600)*.6+"px,0)";
      card.style.opacity=String(Math.max(.4,1-y/700));
    },
    end:(axis,_x,y)=>{ clear();if(axis==="y"&&y>110)closeFP(); }
  },signal);
  if(bar)onSwipe(bar,{
    allow:e=>!!matches(e,"#np-open")||!matches(e,"button,input,.track"),
    end:(axis,_x,y)=>{if(axis==="y"&&y<-40)openFP();}
  },signal);
  return ()=>{life.abort();clear();};
}
export function bindCoverSwipe(cover:HTMLElement):()=>void {
  const life=new AbortController();
  const clear=()=>{cover.style.transform="";};
  onSwipe(cover,{
    move:(axis,x)=>{if(axis==="x")cover.style.transform="translate3d("+x*.35+"px,0,0) rotate("+x*.01+"deg)";},
    end:(axis,x)=>{clear();if(axis==="x"&&Math.abs(x)>=70)document.getElementById(x<0?"next":"prev")?.click();}
  },life.signal);
  return ()=>{life.abort();clear();};
}
