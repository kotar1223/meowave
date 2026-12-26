/* Scoped appearance controls for the decorative Wave, not the player or
   global theme. Only non-sensitive appearance preferences are persisted locally. */
import {coverPulsePalette,readPulsePrefs,savePulsePrefs} from "./pulse-palette";
import type {PulseColorMode,PulsePalette} from "./pulse-palette";
import {PULSE_STYLES,isPulseStyle,readPulseStyle,savePulseStyle,pulseLinePath} from "./pulse-lines";
import type {PulseStyle} from "./pulse-lines";
import {ribbonFace,ribbonPath} from "./pulse-ribbon";

declare global {
 interface Window { MWPulseLook?:{closeIfOpen():boolean;openFrom(anchor:HTMLElement):void} }
}
const MODES:PulseColorMode[]=["white","accent","artwork"];
const icon=(name:string)=>'<span class="material-symbols-rounded" aria-hidden="true">'+name+'</span>';
export type PulseMotionReason="active"|"low"|"reduced"|"lite"|"background"|"hidden";
type Look={sync(force?:boolean):void;setMotion(reason:PulseMotionReason):void;close():boolean;openedFromSettings():boolean;destroy():void};
const stylePreview=(style:PulseStyle)=>style==="ribbon"
 ? '<svg viewBox="0 0 390 176" aria-hidden="true" focusable="false"><path class="pulse-preview-ribbon-face" d="'+ribbonFace(-1,1)+'"/>'+[-1,-.62,-.22,.25,.62,1].map(q=>'<path d="'+ribbonPath(q)+'"/>').join("")+'</svg>'
 : style==="lines"
 ? '<svg viewBox="0 0 390 176" aria-hidden="true" focusable="false">'+[0,4,8,12,16,20,24,27].map(i=>'<path d="'+pulseLinePath(i)+'"/>').join("")+'</svg>'
 : '<svg viewBox="0 0 100 44" aria-hidden="true" focusable="false"><path d="M0 22 C16 22 17 10 31 16 S53 34 66 23 S78 20 100 22 M0 22 C16 22 25 8 39 15 S57 37 69 25 S83 20 100 22 M0 22 C21 22 32 19 42 17 S57 28 73 23 S84 21 100 22"/></svg>';
export function mountPulseLook(art:HTMLElement,hero:HTMLElement,onStyle?:(style:PulseStyle)=>void):Look{
 const prefs=readPulsePrefs(),html=document.documentElement;
 let style=readPulseStyle();
 const mount=hero.querySelector<HTMLElement>(".pulse-wave-settings-host");
 let version=0,lastSrc:string|null=null,lastMode:PulseColorMode|null=null,dead=false;
 let status="white";
 let current:readonly string[]=[];let motion:PulseMotionReason="hidden";
 const ru=()=>html.lang.toLowerCase().startsWith("ru");
 const word=(r:string,e:string)=>ru()?r:e;
 const trigger=document.createElement("button");
 trigger.type="button";trigger.id="pulse-wave-settings-button";trigger.className="pulse-look-button";
 trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-controls","pulse-wave-settings");
 trigger.setAttribute("aria-expanded","false");trigger.innerHTML=icon("palette");
 const overlay=document.createElement("div");
 overlay.id="pulse-wave-settings-overlay";overlay.className="pulse-look-overlay";overlay.hidden=true;
 const panel=document.createElement("section");
 panel.id="pulse-wave-settings";panel.className="pulse-look-panel";
 panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","pulse-look-title");
 panel.innerHTML=
  '<div class="pulse-look-grip" aria-hidden="true"></div>'+
  '<div class="pulse-look-head"><h2 id="pulse-look-title"></h2><button type="button" class="pulse-look-close">'+icon("close")+'</button></div>'+
  '<p class="pulse-look-sub"></p>'+
  '<div class="pulse-look-style-head" aria-hidden="true"></div>'+
  '<div class="pulse-look-styles" role="group">'+PULSE_STYLES.map(s=>
   '<button type="button" data-pulse-style="'+s+'" aria-pressed="false"><span class="pulse-style-preview">'+stylePreview(s)+'</span><span class="pulse-style-name"></span><span class="pulse-look-tick">'+icon("check")+'</span></button>').join("")+'</div>'+
  '<div class="pulse-look-color-head" aria-hidden="true"></div>'+
  '<div class="pulse-look-modes" role="group">'+MODES.map(m=>
   '<button type="button" data-pulse-color="'+m+'" aria-pressed="false"><i class="pulse-look-swatch"></i><span class="pulse-look-label"></span><span class="pulse-look-tick">'+icon("check")+'</span></button>').join("")+'</div>'+
  '<p class="pulse-look-note" role="status"></p>'+
  '<p class="pulse-motion-note pulse-look-note" role="status"></p>'+
  '<div class="pulse-glow-label"><label for="pulse-glow"></label><output id="pulse-glow-value" for="pulse-glow">40%</output></div>'+
  '<input type="range" id="pulse-glow" min="0" max="100" step="5" value="40">'+
  '<button type="button" class="pulse-look-done"></button>';
 overlay.append(panel);
 if(mount)mount.append(trigger);
 document.body.append(overlay);
 let returnAnchor:HTMLElement=trigger;
 let layer:{close():void}|null=null;
 const modeButtons=[...panel.querySelectorAll<HTMLButtonElement>("[data-pulse-color]")];
 const styleButtons=[...panel.querySelectorAll<HTMLButtonElement>("[data-pulse-style]")];
 const closeButton=panel.querySelector<HTMLButtonElement>(".pulse-look-close")!;
 const done=panel.querySelector<HTMLButtonElement>(".pulse-look-done")!;
 const slider=panel.querySelector<HTMLInputElement>("#pulse-glow")!;
 const output=panel.querySelector<HTMLOutputElement>("#pulse-glow-value")!;
 const note=panel.querySelector<HTMLElement>(".pulse-look-note")!;
 const motionNote=panel.querySelector<HTMLElement>(".pulse-motion-note")!;
 function paintMotion(){
  const message=motion==="reduced"?word("Движение отключено системным уменьшением анимаций.","Motion is off because the system requests reduced motion."):
   motion==="lite"?word("Движение отключено экономным режимом.","Motion is off in Lite mode."):
   motion==="background"?word("Выбран фон без Импульса. Выбери Импульс или Физику в настройках фона.","A background without Impulse is selected. Choose Impulse or Physics in background settings."):
   motion==="hidden"?word("Мерцание возобновится, когда Волна видна.","Shimmer resumes when the Wave is visible."):
   motion==="low"?word("Мягкое мерцание с меньшей частотой кадров. Отклик на биты только при доступном анализаторе локального звука.","Gentle low-rate shimmer. Beat response requires an available local audio analyzer."):
   word("Мягкое мерцание. Отклик на биты только при доступном анализаторе локального звука.","Gentle shimmer. Beat response requires an available local audio analyzer.");
  if(motionNote.textContent!==message)motionNote.textContent=message;
 }
 function setMotion(reason:PulseMotionReason){motion=reason;paintMotion()}

 function colorsFor(palette:readonly string[]):string[]{
  if(prefs.mode==="accent")return Array<string>(6).fill("var(--accent,#fff)");
  if(prefs.mode!=="artwork"||!palette.length)return Array<string>(6).fill("#fff");
  const a=palette[0]??"#fff",b=palette[1]??a,c=palette[2]??b,d=palette[3]??c;
  if(palette.length===2)return [a,a,a,b,b,b];
  return [a,a,b,c,d,d];
 }
 function paint(){
  for(const button of styleButtons)button.setAttribute("aria-pressed",String(button.dataset.pulseStyle===style));
  art.dataset.colorMode=prefs.mode;
  art.dataset.paletteStatus=status;
  art.dataset.paletteCount=String(current.length);
  // Diagnostics contain only derived colors, never the source URL or bytes.
  art.dataset.palette=JSON.stringify(current);
  const c=colorsFor(current);
  c.forEach((v,i)=>{art.style.setProperty("--pulse-color-"+(i+1),v);panel.style.setProperty("--pulse-color-"+(i+1),v)});
  art.dataset.glow=String(prefs.glow);
  art.style.setProperty("--pulse-glow",String(prefs.glow/100));
  slider.value=String(prefs.glow);slider.setAttribute("aria-valuetext",prefs.glow+"%");
  output.value=prefs.glow+"%";
  slider.style.setProperty("--pulse-range",prefs.glow+"%");
  for(const button of modeButtons)button.setAttribute("aria-pressed",String(button.dataset.pulseColor===prefs.mode));
  if(prefs.mode==="white")note.textContent=word("Чистая белая волна.","A pure white wave.");
  else if(prefs.mode==="accent")note.textContent=word("Цвет темы. Без акцента — белый.","Uses the theme accent; white without an accent.");
  else if(status==="ready")note.textContent=current.length===1?word("Оттенок текущей обложки.","A shade of the current artwork."):word("Цвета текущей обложки.","Colors of the current artwork.");
  else if(status==="loading")note.textContent=word("Читаем цвета обложки…","Reading artwork colors…");
  else if(status==="neutral")note.textContent=word("Обложка монохромная. Волна белая.","Monochrome artwork. The wave stays white.");
  else note.textContent=word("Нет доступной обложки. Волна белая.","No accessible artwork. The wave stays white.");
  const artwork=panel.querySelector<HTMLElement>('[data-pulse-color="artwork"] .pulse-look-swatch');
  if(artwork){
   const palette=current.length>0?current:((prefs.mode==="artwork")?[]:[]);
   artwork.style.background=palette.length>1?"linear-gradient(115deg,"+palette.join(",")+")":palette[0]||"linear-gradient(115deg,#777,#efefef,#aaa)";
  }
 }
 function localize(){
  paintMotion();
  trigger.setAttribute("aria-label",word("Вид волны","Wave appearance"));trigger.title=trigger.getAttribute("aria-label")||"";
  panel.querySelector("#pulse-look-title")!.textContent=word("Вид волны","Wave appearance");
  panel.querySelector(".pulse-look-sub")!.textContent=word("Меняет только визуализацию","Only changes the visualization");
  panel.querySelector(".pulse-look-modes")!.setAttribute("aria-label",word("Цвет волны","Wave color"));
  panel.querySelector(".pulse-look-styles")!.setAttribute("aria-label",word("Стиль волны","Wave style"));
  panel.querySelector(".pulse-look-style-head")!.textContent=word("Стиль","Style");
  panel.querySelector(".pulse-look-color-head")!.textContent=word("Цвет","Color");
  for(const b of styleButtons)b.querySelector(".pulse-style-name")!.textContent=b.dataset.pulseStyle==="ribbon"?word("Лента","Ribbon"):b.dataset.pulseStyle==="lines"?word("Линии","Lines"):word("Импульс","Impulse");
  closeButton.setAttribute("aria-label",word("Закрыть","Close"));done.textContent=word("Готово","Done");
  panel.querySelector(".pulse-glow-label label")!.textContent=word("Свечение","Glow");
  for(const b of modeButtons)b.querySelector(".pulse-look-label")!.textContent=b.dataset.pulseColor==="white"?word("Белый","White"):b.dataset.pulseColor==="accent"?word("Акцент","Accent"):word("Обложка","Artwork");
 }
 const src=()=>typeof S==="object"?(window.mwPresentationArt?.(S.current)||S.current?.art||""):"";
 function sync(force=false){
  if(dead)return;
  const source=src();
  if(!force&&lastSrc===source&&lastMode===prefs.mode)return;
  lastSrc=source;lastMode=prefs.mode;
  const token=++version;
  current=[];
  if(prefs.mode!=="artwork"){status=prefs.mode;paint();return}
  if(!source){status="unavailable";paint();return}
  status="loading";paint();
  void coverPulsePalette(source).then((p:PulsePalette)=>{
   if(dead||token!==version||prefs.mode!=="artwork"||src()!==source)return;
   current=p.colors;status=p.reason;paint();
  }).catch(()=>{if(!dead&&token===version){status="unavailable";current=[];paint()}});
 }
 function position(){
  if(overlay.hidden||matchMedia("(max-width:700px)").matches)return;
  const r=returnAnchor.getBoundingClientRect(),width=Math.min(340,innerWidth-24),height=panel.offsetHeight;
  const top=r.bottom+8+height<=innerHeight-12?r.bottom+8:Math.max(12,r.top-height-8);
  panel.style.left=Math.max(12,Math.min(innerWidth-width-12,r.right-width))+"px";
  panel.style.top=top+"px";
 }
 function openFrom(anchor:HTMLElement){
  if(dead||!anchor.isConnected)return;
  if(!overlay.hidden&&returnAnchor!==anchor)returnAnchor.setAttribute("aria-expanded","false");
  returnAnchor=anchor;
  anchor.setAttribute("aria-haspopup","dialog");
  anchor.setAttribute("aria-controls","pulse-wave-settings");
  overlay.hidden=false;returnAnchor.setAttribute("aria-expanded","true");
  if(!layer){layer={close:()=>{close()}};window.MW3?.layer.push(layer)}
  sync(true);position();
  (styleButtons.find(b=>b.dataset.pulseStyle===style)||modeButtons.find(b=>b.dataset.pulseColor===prefs.mode)||closeButton).focus({preventScroll:true});
 }
 function openedFromSettings():boolean{
  return !overlay.hidden&&(!!returnAnchor.closest("#setov,#v-settings")||
   (!!returnAnchor.closest("#wvs")&&document.getElementById("setov")?.dataset.open==="true"));
 }
 function close():boolean{
  if(overlay.hidden)return false;
  overlay.hidden=true;returnAnchor.setAttribute("aria-expanded","false");
  if(layer){window.MW3?.layer.drop(layer);layer=null}
  const back=returnAnchor;returnAnchor=trigger;
  if(back.isConnected&&back.getClientRects().length)back.focus({preventScroll:true});
  else if(trigger.isConnected&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
  return true;
 }
 function toggle(){if(!close())openFrom(trigger)}
 function key(e:KeyboardEvent){
  if(overlay.hidden)return;
  if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();close();return}
  if(e.key==="Tab"){
   const tabbables=[...panel.querySelectorAll<HTMLElement>("button,input")].filter(x=>!x.hasAttribute("disabled"));
   const first=tabbables[0],last=tabbables.at(-1);
   if(first&&last&&e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
   else if(first&&last&&!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
  }
 }
 function languageChanged(){localize();paint()}
 const la=new MutationObserver(languageChanged);la.observe(html,{attributes:true,attributeFilter:["lang"]});
 trigger.addEventListener("click",toggle);closeButton.addEventListener("click",close);done.addEventListener("click",close);
 overlay.addEventListener("click",e=>{if(e.target===overlay)close()});
 for(const b of styleButtons)b.addEventListener("click",()=>{
  const next=b.dataset.pulseStyle;if(!isPulseStyle(next)||style===next)return;
  style=next;savePulseStyle(style);onStyle?.(style);paint();
 });
 for(const b of modeButtons)b.addEventListener("click",()=>{
  const mode=b.dataset.pulseColor as PulseColorMode;
  if(!MODES.includes(mode)||prefs.mode===mode)return;
  prefs.mode=mode;savePulsePrefs(prefs);sync(true);
 });
 slider.addEventListener("input",()=>{
  prefs.glow=Math.round(Math.max(0,Math.min(100,Number(slider.value)||0)));
  savePulsePrefs(prefs);paint();
 });
 // Existing cover decoding hook: no extra network access. Reevaluate only
 // in Artwork mode. An actually loaded matching DOM image may also become
 // canvas-readable later in the same track.
 const paletteReady=()=>{if(prefs.mode==="artwork")sync(true)};
 const loaded=(e:Event)=>{
  if(prefs.mode!=="artwork"||!(e.target instanceof HTMLImageElement))return;
  const source=src();
  if(source&&(e.target.src===source||e.target.currentSrc===source))sync(true);
 };
 document.addEventListener("mw:pulsepalette",paletteReady);
 document.addEventListener("load",loaded,true);
 window.addEventListener("resize",position);
 document.addEventListener("keydown",key,true);
 window.MWPulseLook={closeIfOpen:close,openFrom};
 localize();sync(true);
 return {
  sync,setMotion,close,openedFromSettings,
  destroy(){
   dead=true;++version;close();la.disconnect();
   document.removeEventListener("mw:pulsepalette",paletteReady);document.removeEventListener("load",loaded,true);
   window.removeEventListener("resize",position);document.removeEventListener("keydown",key,true);
   overlay.remove();trigger.remove();if(window.MWPulseLook?.closeIfOpen===close)delete window.MWPulseLook;
  },
 };
}
