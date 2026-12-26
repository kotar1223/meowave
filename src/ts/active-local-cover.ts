/** One visible-player local cover, separate from the bounded 160px gallery
 * cache. Latest selection wins; at most one resident URL and one native
 * decode in flight. No track metadata, account, persistence or network. */
export interface ActiveCoverTrack {s?:string;id?:string|number;blob?:unknown}
export interface ActiveCoverOptions<T extends ActiveCoverTrack>{
 present:(track:T)=>boolean;
 read:(file:Blob)=>Promise<string|null>;
 changed:(track:T)=>void;
 revoke?:(url:string)=>void;
}
interface Job<T>{track:T;key:string;file:Blob;done:boolean}
export function attachActiveCover<T extends ActiveCoverTrack>(opt:ActiveCoverOptions<T>){
 const revoke=opt.revoke??(url=>URL.revokeObjectURL(url));
 let wanted:Job<T>|null=null,running:Job<T>|null=null,resident:{job:Job<T>;url:string}|null=null,stopped=false;
 const failed=new WeakSet<Blob>();
 const key=(t:T|null|undefined)=>t?.s==="local"&&t.id!==undefined&&String(t.id)!==""&&t.blob instanceof Blob?String(t.id):null;
 const matches=(job:Job<T>,t:T|null|undefined)=>key(t)===job.key&&t?.blob===job.file;
 const release=()=>{if(resident){revoke(resident.url);resident=null}};
 const pump=()=>{
  if(stopped||running||!wanted||wanted.done||failed.has(wanted.file)||!opt.present(wanted.track))return;
  const job=wanted;running=job;
  void Promise.resolve().then(()=>opt.read(job.file)).then(url=>{
   if(!url?.startsWith("blob:")){failed.add(job.file);return}
   if(stopped||wanted!==job||!matches(job,job.track)||!opt.present(job.track)){revoke(url);return}
   release();resident={job,url};try{opt.changed(job.track)}catch{/* rendering failure does not alter playback */}
  }).catch(()=>{failed.add(job.file)}).finally(()=>{job.done=true;running=null;pump()});
 };
 return {
  select(track:T|null|undefined){
   if(stopped)return;const id=key(track);
   if(!id||!track||!opt.present(track)){wanted=null;release();return}
   if(wanted&&matches(wanted,track)){pump();return}
   wanted={track,key:id,file:track.blob as Blob,done:false};release();pump();
  },
  get(track:T|null|undefined):string|null{
   return resident&&track&&matches(resident.job,track)&&opt.present(track)?resident.url:null
  },
  dispose(){stopped=true;wanted=null;release()}
 }
}
