/*
 * Artwork palette for Wave decoration only.
 * Never fetches remote art, never uses a proxy or bypasses canvas CORS.
 * A local data/blob image is safe to decode; a matching already-loaded
 * HTMLImageElement can be read only if the browser allows canvas readback.
 * Palette swatches are derived from actual cover pixels, not invented hues.
 */
type RGB = [number,number,number];
export type PulseColorMode = "white" | "accent" | "artwork";
export type PulsePalette = {readonly colors:readonly string[];readonly reason:"ready"|"neutral"|"unavailable"};
const unavailable:PulsePalette={colors:[],reason:"unavailable"};
const memory=new Map<string,PulsePalette>();

function luminance([r,g,b]:RGB):number{return .2126*r+.7152*g+.0722*b}
function hue([r,g,b]:RGB):number{
 const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
 if(!d)return 0;
 const h=hi===r?(g-b)/d:hi===g?2+(b-r)/d:4+(r-g)/d;
 return ((h*60)%360+360)%360;
}
function hueDistance(a:number,b:number):number{
 const d=Math.abs(a-b);return Math.min(d,360-d);
}
function rgbDistance(a:RGB,b:RGB):number{return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])}
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));

/** Extract representative, distinct, non-neutral swatches from tiny RGBA. */
export function paletteFromPixels(pixels:Uint8ClampedArray):string[]{
 const bins=new Map<number,{sum:RGB;count:number;score:number}>();
 let usable=0;
 for(let i=0;i+3<pixels.length;i+=4){
  const r=pixels[i]!,g=pixels[i+1]!,b=pixels[i+2]!,a=pixels[i+3]!;
  if(a<180)continue;
  const max=Math.max(r,g,b),min=Math.min(r,g,b),chroma=max-min;
  if(max<38||min>236||chroma<24||chroma/Math.max(1,max)<.17)continue;
  usable++;
  // Ten-step RGB buckets suppress image compression noise. The reported
  // color is the mean of real pixels in a cluster, not a synthetic RGB bin.
  const key=(Math.floor(r/28)*100+Math.floor(g/28)*10+Math.floor(b/28));
  const entry=bins.get(key)||{sum:[0,0,0],count:0,score:0};
  entry.sum[0]+=r;entry.sum[1]+=g;entry.sum[2]+=b;entry.count++;
  entry.score+=(.65+.35*chroma/255);
  bins.set(key,entry);
 }
 // Ignore sparse colored speckles on otherwise truly grayscale art.
 if(usable<Math.max(6,pixels.length/4*.025))return [];
 const clusters=[...bins.values()].map(({sum,count,score})=>{
  const color:RGB=[sum[0]/count,sum[1]/count,sum[2]/count];
  return {color,count,score:score*(.75+.25*(1-Math.abs(luminance(color)/255-.50)))};
 }).filter(x=>x.count>=Math.max(2,usable*.008)).sort((a,b)=>b.score-a.score);
 const chosen:RGB[]=[];
 for(const {color} of clusters){
  if(chosen.length>=4)break;
  // A second slightly different blue is not a second hue. Keep one
  // meaningful sample of each color family, but allow dark/light variants
  // only if they are genuinely distinct in both hue and distance.
  if(chosen.every(c=>hueDistance(hue(c),hue(color))>=23&&rgbDistance(c,color)>=45))chosen.push(color);
 }
 // Artwork mode is a multicolor palette. One hue (including a warm/cool
 // monochrome cover) cannot supply a distinct gradient without inventing
 // an unsupported second hue, so it intentionally falls back to white.
 if(chosen.length<2)return [];
 // Preserve each extracted hue, lift the stroke toward a luminous pastel and temper very
 // saturated ones so decorative glow on a dark background remains visible
 // without turning the whole UI into a colored wash.
 return chosen.map(c=>{
  const Y=luminance(c);
  const mix=clamp(.40+Math.max(0,115-Y)/255*.30,.40,.54);
  const tone=c.map(v=>Math.round(v+(255-v)*mix));
  return "rgb("+tone[0]+", "+tone[1]+", "+tone[2]+")";
 });
}
function sample(image:HTMLImageElement):PulsePalette{
 if(!image.complete||!image.naturalWidth||!image.naturalHeight)return unavailable;
 try{
  const c=document.createElement("canvas");c.width=c.height=32;
  const g=c.getContext("2d",{willReadFrequently:true});
  if(!g)return unavailable;
  g.drawImage(image,0,0,32,32);
  const colors=paletteFromPixels(g.getImageData(0,0,32,32).data);
  return colors.length?{colors,reason:"ready"}:{colors:[],reason:"neutral"};
 }catch{return unavailable}
}
function existingImage(src:string):HTMLImageElement|undefined{
 // Exact source or normalized URL equality. Never assign a network URL
 // to an Image, even when same-origin, just to extract a palette.
 const normalized=src.startsWith("data:")||src.startsWith("blob:")?src:(()=>{
  try{return new URL(src,document.baseURI).href}catch{return src}
 })();
 return [...document.images].find(im=>
  im.complete&&im.naturalWidth>0&&(im.currentSrc===src||im.src===src||im.currentSrc===normalized||im.src===normalized));
}
function safeLocal(src:string):boolean{
 // User-provided embedded raster artwork and object URLs can be decoded
 // without a request to an outside service. SVG data is deliberately not
 // loaded because it is not required for normal album metadata artwork.
 return /^data:image\/(?:png|jpe?g|webp|gif|bmp|avif);/i.test(src)&&src.length<=16*1024*1024
  || src.startsWith("blob:");
}
function remember(src:string,p:PulsePalette){
 if(p.reason==="unavailable")return p; // retry if the real cover later loads
 memory.delete(src);memory.set(src,p);
 while(memory.size>32){const first=memory.keys().next().value;if(typeof first!=="string")break;memory.delete(first)}
 return p;
}
export async function coverPulsePalette(src:string|undefined|null):Promise<PulsePalette>{
 if(!src)return unavailable;
 const hit=memory.get(src);if(hit)return hit;
 const existing=existingImage(src);
 if(existing)return remember(src,sample(existing));
 if(!safeLocal(src))return unavailable;
 // For a known local object URL, the browser either resolves the bytes
 // from its object store or fails. There is no remote URL fallback.
 return new Promise(resolve=>{
  const im=new Image();
  let done=false;
  const finish=(p:PulsePalette)=>{
   if(done)return;done=true;clearTimeout(timer);im.onload=null;im.onerror=null;
   resolve(remember(src,p));
  };
  const timer=setTimeout(()=>finish(unavailable),2500);
  im.onload=()=>finish(sample(im));im.onerror=()=>finish(unavailable);
  try{im.src=src}catch{finish(unavailable)}
 });
}

export type PulsePrefs={mode:PulseColorMode;glow:number};
const modeOk=(v:string|null):v is PulseColorMode=>v==="white"||v==="accent"||v==="artwork";
export function readPulsePrefs():PulsePrefs{
 let mode:PulseColorMode="white",glow=40;
 try{
  const v=localStorage.getItem("mw.pulse.color");
  if(modeOk(v))mode=v;
  const raw=localStorage.getItem("mw.pulse.glow");
  if(raw!==null&&raw.trim()!==""){
   const n=Number(raw);if(Number.isFinite(n))glow=Math.round(clamp(n,0,100));
  }
 }catch{}
 return {mode,glow};
}
export function savePulsePrefs(prefs:PulsePrefs):void{
 try{
  localStorage.setItem("mw.pulse.color",prefs.mode);
  localStorage.setItem("mw.pulse.glow",String(Math.round(clamp(prefs.glow,0,100))));
 }catch{}
}

declare global {
 interface Window {
  MWPulsePalette?: {remember(src:string,pixels:Uint8ClampedArray):void};
 }
}
// The app can reuse an existing successful, CORS-clean artwork decode.
// This hook never causes an image request and receives no audio/personal data.
if(typeof window!=="undefined")window.MWPulsePalette={
 remember(src,pixels){
  if(!src||!(pixels instanceof Uint8ClampedArray))return;
  const colors=paletteFromPixels(pixels);
  remember(src,colors.length?{colors,reason:"ready"}:{colors:[],reason:"neutral"});
  document.dispatchEvent(new Event("mw:pulsepalette"));
 }
};
