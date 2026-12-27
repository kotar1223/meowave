/** A deliberately bounded view of the existing on-device recent list. This is
 * not a play-count log: app.js records the last opening of each track and
 * keeps at most 50 distinct items. No new persistence or telemetry. */
export type RecentRange = 7 | 30 | "all";
export interface RecentFilter {
  range: RecentRange;
  query: string;
  localOnly: boolean;
}
interface RecentTrack {
  id?: string | number;
  s?: string;
  mode?: string;
  t?: string;
  a?: string;
  al?: unknown;
}
interface RecentItem {
  tr?: RecentTrack;
  at?: unknown;
}
const DAY=86_400_000;
const searchable=(v:unknown):string=>typeof v==="string"?v.normalize("NFKC").trim().toLowerCase():"";
function key(track:RecentTrack):string|null {
  if(typeof track.s!=="string"||!track.s.trim()||track.mode==="empty")return null;
  if((typeof track.id!=="string"&&typeof track.id!=="number")||
    (typeof track.id==="number"&&!Number.isFinite(track.id))||String(track.id).trim()==="")return null;
  return JSON.stringify([track.s,String(track.id)]);
}
export function localHistoryOverview<T extends RecentItem>(history:readonly T[],filter:RecentFilter,now=Date.now()){
  // Parse defensively, never mutate the original track, history or queue.
  // Restored history may include an old duplicate or malformed item.
  const sorted=history.flatMap(item=>{
    const track=item?.tr,at=item?.at;
    if(!track||!key(track))return [];
    // Keep an otherwise valid old record with a broken/absent timestamp in
    // "All"; it cannot truthfully be assigned to a day range. A future valid
    // timestamp (e.g. clock change) is no newer than the current opening.
    const dated=typeof at==="number"&&Number.isFinite(at)&&at>=0?Math.min(at,now):null;
    return [{item,track,at:dated}];
  }).sort((a,b)=>(b.at??-1)-(a.at??-1));
  const seen=new Set<string>();
  const entries=sorted.filter(({track})=>{
    const k=key(track);if(k===null||seen.has(k))return false;
    seen.add(k);return true;
  }).slice(0,50);
  const range=entries.filter(({at})=>filter.range==="all"||(at!==null&&now-at<=filter.range*DAY));
  const names=new Set<string>();
  for(const {track} of range){
    const name=searchable(track.a);
    if(name&&name!=="—"&&name!=="-")names.add(name);
  }
  const terms=searchable(filter.query).split(/\s+/).filter(Boolean);
  const results=range.filter(({track})=>{
    if(filter.localOnly&&track.s!=="local")return false;
    const label=[track.t,track.a,track.al].map(searchable).join(" ");
    return terms.every(t=>label.includes(t));
  }).map(({item})=>item);
  return {total:entries.length,rangeCount:range.length,artistCredits:names.size,
    localCount:range.filter(({track})=>track.s==="local").length,results};
}
/** Resolve local-only replay to the existing current local library objects,
 * not restored history metadata (which may have lost the backing Blob).
 * The caller still uses the canonical playback entry point. */
export function recentLocalReplay<T extends RecentTrack>(matches:readonly RecentItem[],library:readonly T[],usable:(track:T)=>boolean):T[]{
  const available=new Map<string,T>();
  for(const track of library){
    const k=key(track);if(k&&track.s==="local"&&usable(track))available.set(k,track);
  }
  const replay:T[]=[],seen=new Set<string>();
  for(const {tr} of matches){
    const k=tr?.s==="local"?key(tr):null;
    if(!k||seen.has(k))continue;
    const canonical=available.get(k);
    if(!canonical)continue;
    seen.add(k);replay.push(canonical);
  }
  return replay;
}
