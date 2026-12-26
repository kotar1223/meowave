/** One resizable desktop panel; CSS scale/window resize only changes geometry.
 * Keep the requested width separately from the clamped width so temporarily
 * shrinking a window does not destroy the listener's chosen size. */
const KEY = "mw.focus.desktop-panel";
const DEFAULT_WIDTH = 282;
const clamp = (n:number,min:number,max:number) => Math.round(Math.min(max,Math.max(min,n)));

export function mountDesktopShell(panel:HTMLElement):void {
  const app = document.getElementById("app"), main = panel.parentElement,
    toggle = document.querySelector<HTMLButtonElement>("#focus-side-toggle"),
    grip = document.querySelector<HTMLElement>("#focus-side-resize");
  if(!app || !main || !toggle || !grip || app.dataset.focusPanel) return;
  let preferredOpen:boolean|null = null, overlayOpen=false, lastInline:boolean|null=null, shown = false, requested = DEFAULT_WIDTH;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)||"{}");
    if(typeof saved.open==="boolean")preferredOpen=saved.open;
    if(Number.isFinite(saved.width)) requested = clamp(saved.width,224,460);
  } catch {}
  const persist = () => {try {localStorage.setItem(KEY,JSON.stringify({open:preferredOpen,width:requested}));} catch {}};
  const bounds = () => {
    const w=main.clientWidth, inline=w>=664;
    // Keep at least 440px of usable music page in a docked layout. On narrow
    // desktops the same panel becomes an edge drawer, not a second navigator.
    const max=Math.min(460,Math.max(160,inline?w-440:Math.min(w-24,w*.72)));
    return {min:Math.min(224,max),max,inline};
  };
  function render():void {
    const {min,max,inline}=bounds(), w=clamp(requested,min,max);
    // Desktop dock preference persists. The narrow drawer is a temporary
    // explicit action, never inherited from a wide window or a restart.
    if(lastInline!==null&&lastInline!==inline)overlayOpen=false;
    lastInline=inline;
    shown=inline?(preferredOpen??true):overlayOpen;
    if(!shown&&(panel.contains(document.activeElement)||document.activeElement===grip))toggle!.focus({preventScroll:true});
    app!.style.setProperty("--focus-panel-size",w+"px");
    app!.dataset.focusPanel=shown?(inline?"inline":"overlay"):"closed";
    panel.hidden=grip!.hidden=!shown;
    // aria-controls remains valid even when the sidebar is hidden.
    toggle!.setAttribute("aria-expanded",String(shown));
    toggle!.setAttribute("aria-pressed",String(shown));
    grip!.setAttribute("aria-valuemin",String(Math.round(min)));
    grip!.setAttribute("aria-valuemax",String(Math.round(max)));
    grip!.setAttribute("aria-valuenow",String(w));
    grip!.setAttribute("aria-valuetext",w+" px");
    const ru=document.documentElement.lang==="ru";
    toggle!.setAttribute("aria-label",shown?(ru?"Скрыть панель «Сейчас играет»":"Hide Now playing panel"):(ru?"Показать панель «Сейчас играет»":"Show Now playing panel"));
    toggle!.title=toggle!.getAttribute("aria-label")!;
    grip!.setAttribute("aria-label",ru?"Ширина панели «Сейчас играет»":"Now playing panel width");
    const icon=toggle!.querySelector("span");
    if(icon)icon.textContent=shown?"right_panel_close":"right_panel_open";
  }
  toggle.hidden=false;
  toggle.addEventListener("click",()=>{
    if(shown && panel.contains(document.activeElement))toggle.focus();
    if(bounds().inline)preferredOpen=!shown;else overlayOpen=!shown;
    render();persist();
  });
  let drag:{id:number;x:number;width:number}|null=null;
  grip.addEventListener("pointerdown",e=>{
    if(e.button!==0||drag)return;
    const {min,max}=bounds();
    drag={id:e.pointerId,x:e.clientX,width:clamp(requested,min,max)};
    grip.setPointerCapture(e.pointerId);
    app.dataset.focusPanelDragging="true";
    e.preventDefault();
  });
  grip.addEventListener("pointermove",e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const {min,max}=bounds();requested=clamp(drag.width+drag.x-e.clientX,min,max);render();
  });
  const end=(e:PointerEvent)=>{
    if(!drag||e.pointerId!==drag.id)return;
    const id=drag.id;drag=null;delete app.dataset.focusPanelDragging;
    if(grip.hasPointerCapture(id))grip.releasePointerCapture(id);
    persist();
  };
  for(const name of ["pointerup","pointercancel","lostpointercapture"] as const)grip.addEventListener(name,end);
  grip.addEventListener("keydown",e=>{
    const {min,max}=bounds(),w=clamp(requested,min,max);
    const step=e.shiftKey?48:12;
    const n=e.key==="ArrowLeft"?w+step:e.key==="ArrowRight"?w-step:e.key==="Home"?min:e.key==="End"?max:null;
    if(n===null)return;
    e.preventDefault();requested=clamp(n,min,max);render();persist();
  });
  let frame=0;
  const resized=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;render()})};
  if(typeof ResizeObserver==="function")new ResizeObserver(resized).observe(main);
  else window.addEventListener("resize",resized,{passive:true});
  const root=document.documentElement;
  new MutationObserver(records=>{
    if(records.some(r=>r.attributeName==="data-view"||r.attributeName==="data-focus-comms"||r.attributeName==="data-setov")){
      overlayOpen=false;
    }
    render();
  }).observe(root,{attributes:true,attributeFilter:["lang","data-view","data-focus-comms","data-setov"]});
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||event.defaultPrevented||!overlayOpen||bounds().inline||
      root.dataset.setov==="open"||root.dataset.focusComms||
      document.getElementById("fp")?.dataset.open==="true")return;
    overlayOpen=false;render();toggle!.focus({preventScroll:true});
  });
  render();
}
