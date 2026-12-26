import { readLocalArtwork } from "./local-art";
/** Session-only presentation state. NEVER copy local cover URLs to a shared
 * track, playlist, presence, Discord or persisted prefs. */
export interface LocalArtTrack {s?:string;id?:string|number;blob?:unknown;art?:string|null}
export interface LocalArtOptions<T extends LocalArtTrack> {
  present:(track:T)=>boolean;
  changed:(tracks:readonly T[])=>void;
  read?:(file:Blob)=>Promise<string|null>;
  revoke?:(url:string)=>void;
}
export interface LocalArt<T extends LocalArtTrack>{
  offer:(track:T,priority?:boolean)=>void;get:(track:LocalArtTrack|null|undefined)=>string|null;
  remove:(track:T)=>void;dispose:()=>void;
}
export const CACHE_LIMITS={inFlight:2,waiting:96,resident:96} as const;
type Job<T>={key:string;track:T;file:Blob};
type Cover<T>=Job<T>&{url:string};
export function attachLocalArt<T extends LocalArtTrack>(opt:LocalArtOptions<T>):LocalArt<T>{
  const decode=opt.read??readLocalArtwork,revoke=opt.revoke??(url=>URL.revokeObjectURL(url));
  const pending=new Map<string,Job<T>>(),queue:Job<T>[]=[],covers=new Map<string,Cover<T>>(),empty=new WeakSet<Blob>(),changed=new Set<T>();
  let running=0,stopped=false,pumpTimer:ReturnType<typeof setTimeout>|undefined,paintTimer:ReturnType<typeof setTimeout>|undefined;
  const key=(tr:LocalArtTrack|null|undefined)=>tr?.s==="local"&&tr.id!==undefined&&String(tr.id)!==""?String(tr.id):null;
  const note=(tr:T)=>{changed.add(tr);if(!stopped&&paintTimer===undefined)paintTimer=setTimeout(()=>{
    paintTimer=undefined;const list=Array.from(changed);changed.clear();if(!stopped&&list.length)opt.changed(list);
  },32);};
  const evict=(k:string)=>{const entry=covers.get(k);if(entry){covers.delete(k);revoke(entry.url);note(entry.track);}};
  const pump=()=>{
    pumpTimer=undefined;
    while(!stopped&&running<CACHE_LIMITS.inFlight&&queue.length){
      const job=queue.shift();if(!job)break;
      if(pending.get(job.key)!==job)continue;
      if(!opt.present(job.track)||job.track.blob!==job.file){pending.delete(job.key);continue;}
      running++;
      void Promise.resolve().then(()=>decode(job.file)).then(url=>{
        const current=pending.get(job.key)===job&&!stopped&&opt.present(job.track)&&job.track.blob===job.file;
        if(!current){if(url?.startsWith("blob:"))revoke(url);return;}
        if(!url?.startsWith("blob:")){empty.add(job.file);return;}
        evict(job.key);covers.set(job.key,{...job,url});note(job.track);
        if(covers.size>CACHE_LIMITS.resident){const oldest=covers.keys().next();if(!oldest.done)evict(oldest.value);}
      }).catch(()=>{/* Invalid metadata must never stop playback/UI. */}).finally(()=>{
        if(pending.get(job.key)===job)pending.delete(job.key);running--;schedule();
      });
    }
  };
  const schedule=()=>{if(!stopped&&queue.length&&pumpTimer===undefined)pumpTimer=setTimeout(pump,0);};
  const offer=(tr:T,priority=false)=>{
    const k=key(tr),f=tr.blob;if(stopped||!k||!(f instanceof Blob)||tr.art||empty.has(f))return;
    if(covers.get(k)?.file===f||pending.get(k)?.file===f)return;
    if(queue.length>=CACHE_LIMITS.waiting){
      if(!priority)return;const last=queue.pop();if(last&&pending.get(last.key)===last)pending.delete(last.key);
    }
    const job={key:k,track:tr,file:f};pending.set(k,job);
    if(priority)queue.unshift(job);else queue.push(job);schedule();
  };
  return {offer,get(tr){
    const k=key(tr);if(!k||!tr)return null;
    const c=covers.get(k);if(!c||(tr.blob instanceof Blob&&tr.blob!==c.file))return null;
    // Touch the resident LRU only, never touch the shared/persisted track.
    covers.delete(k);covers.set(k,c);return c.url;
  },remove(tr){
    const k=key(tr);if(!k)return;
    const job=pending.get(k);if(job?.track===tr)pending.delete(k);
    if(covers.get(k)?.track===tr)evict(k);
  },dispose(){
    stopped=true;clearTimeout(pumpTimer);clearTimeout(paintTimer);pending.clear();queue.length=0;changed.clear();
    for(const c of covers.values())revoke(c.url);covers.clear();
  }};
}
