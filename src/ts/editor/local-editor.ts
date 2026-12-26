/** Offline LRC editor utilities. Only operate on the caller's supplied text
 * and the existing preference keys; no network, package or media dependency. */
export interface TextLine { text:string; at?:number }
export interface EditorDoc {synced:boolean; lines:TextLine[]}
export type Stamps=Pick<Storage,"getItem"|"setItem"|"removeItem">;
export interface Metadata {a?:string; t?:string;mode?:string}
const stamp=/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const meta=/^\[(?:ar|al|ti|au|by|length|re|ve|la|tool|id):.*]$/i;

export function parseLrc(value:string|null|undefined):EditorDoc {
  const lines:TextLine[]=[];let offset=0,synced=false;
  for(const raw of (value??"").split(/\r?\n/)){
    const row=raw.trim();if(!row)continue;
    const adjustment=/^\[offset:\s*([+-]?\d+)\s*]$/i.exec(row);
    if(adjustment){offset=Number(adjustment[1])/1000;continue;}
    if(meta.test(row))continue;
    const times:number[]=[];let end=0;
    for(const m of row.matchAll(stamp)){
      const fractions=m[3]?Number("0."+m[3]):0;
      times.push(Number(m[1])*60+Number(m[2])+fractions);end=m.index+m[0].length;
    }
    const text=row.slice(end).trim();
    if(times.length){synced=true;for(const at of times)lines.push({at,text});}
    else lines.push({text:row});
  }
  if(synced){
    if(offset && Number.isFinite(offset))for(const l of lines)
      if(l.at!==undefined)l.at=Math.max(0,Math.round((l.at-offset)*1000)/1000);
    lines.sort((a,b)=>(a.at??0)-(b.at??0));
  }
  return {synced,lines};
}
export function formatLrc(doc:{lines?:readonly TextLine[]}|null|undefined):string {
  return (doc?.lines??[]).map(l=>{
    if(l.at===undefined||l.at===null)return l.text||"";
    const cs=Math.max(0,Math.round(l.at*100));
    const pad=(v:number)=>String(v).padStart(2,"0");
    return "["+pad(Math.floor(cs/6000))+":"+pad(Math.floor(cs/100)%60)+"."+pad(cs%100)+"] "+(l.text||"");
  }).join("\n");
}
export function songOffsetKey(tr:Metadata|null|undefined):string {
  const part=(s:string|undefined)=>(s??"").trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"_");
  const a=part(tr?.a),t=part(tr?.t);return a&&t?"song:"+a+"::"+t:"";
}
const prefix="mw.lyoff.";
function ownKeys(tr:Metadata,id:string):string[] {
  return [id,songOffsetKey(tr)].filter(Boolean).map(k=>prefix+k);
}
export function readOffset(store:Stamps,tr:Metadata|null|undefined,id:string):number {
  if(!tr||tr.mode==="empty")return 0;
  try {
    for(const k of [...ownKeys(tr,id),prefix+"global"]){
      const raw=store.getItem(k);
      if(raw===null||!Number.isFinite(Number(raw)))continue;
      return Number(raw);
    }
  } catch { /* Storage is optional in private/sandboxed WebViews. */ }
  return 0;
}
export function writeOffset(store:Stamps,tr:Metadata,id:string,seconds:number,global=false):void {
  if(!Number.isFinite(seconds))return;
  const text=String(Math.round(seconds*10)/10);
  try { for(const key of global?[prefix+"global"]:ownKeys(tr,id))store.setItem(key,text); }
  catch { /* Optional local preference persistence, never stop playback. */ }
}
export function clearOffset(store:Stamps,tr:Metadata,id:string):void {
  try { for(const key of ownKeys(tr,id))store.removeItem(key); }
  catch { /* Leave existing preferences intact when storage denies access. */ }
}
export const localEditor={parseLrc,formatLrc,songOffsetKey,readOffset,writeOffset,clearOffset};
