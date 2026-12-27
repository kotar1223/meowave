import { createLocalWave, type OwnWaveRuntime } from "./wave-local-runtime";
import {mountCollectionLayout} from "./focus/collections-layout";
import { trackKey as waveKey } from "./wave-engine";
import type { CollectionId } from "./wave-engine";
declare function toggleDislike(tr:MwTrack):void;
/* Meowave — discover.ts

   Everything that came with the "platform recommendations" round:
   - My Wave 2.0: Yandex Music's own rotor ("Моя волна") with its mood,
     character and language settings and real feedback, or — without a Yandex
     account — a wave mixed from the free services' radios seeded by the
     user's favourites, with the same knobs;
   - the in-flow collections on the home screen (library groups and optional provider charts, new releases,
     moods, editorial playlists of every connected service);
   - collection pages and artist pages (Spotify's public artist card: header,
     monthly listeners, top tracks with play counts, releases, related);
   - drag & drop / paste of links, app-wide wallpaper settings and the
     cover-follow switch.

   A classic script loaded after app.js: it shares app.js's globals (S, TRACKS,
   queue, setTrack, inv, t …) and plugs into the hooks app.js leaves for it
   (wave2Start, wave2Extend, waveNoteStart, waveNoteEnd). */

/* discover.ts — was src/discover.js until step 2 of the stack rewrite
   (HANDOFF.md); the wave, the sheets, the pages, links and wallpapers are
   unchanged, and so are the hooks, window.MWDISC / hsForget / paintHero /
   renderWaveHint and the wrapped openArtist / renderArtist / renderSrv /
   applyI18n. It needs app.js's globals at start (S, TRACKS, setTrack, svc,
   window.applyI18n … — see globals.d.ts), so initDiscover() runs in
   afterLegacy(), right after initM3() — where the old script stood, after
   app.js and m3.js — and before initSearch(), whose screen renders shelves
   with MWDISC.shelvesHTML.

   messenger.ts starts after this module and search.ts, where messenger.js
   stood (after discover.js and search2.js), so its applyI18n() at start
   goes through the wrapper below as before step 2: the hero and the sheet
   tabs are reset and painted again, the sheet body is marked unread
   (data-svc=""). The applyI18n() wrappers nest as they did: m3.ts's inside,
   this one outside. */

/** S.x.wave once waveCfg() has put every field in range. */
interface DcWaveCfg { src: string; div: string; mood: string; lang: string; [k: string]: string }
/** My Wave 2.0 as it plays. */
interface DcWave {
  /** where the wave comes from now: ym — the Yandex rotor; ytm, sc, dz — the mixed wave; "" — nowhere */
  src: string;
  /** the rotor's session and batch (wave_ym_start) and the seeds it was started with */
  session: string | null;
  batch: string | null;
  seeds: string[];
  /** the wave's track playing now */
  cur: MwTrack | null;
  /** MWM.key() of everything already queued or played */
  seen: Set<string>;
  /** artistKey() → skips inside half a minute */
  skipA: Map<string, number>;
  liked: MwTrack[];
  /** ymRef() of what played — the rotor's queue */
  played: string[];
  busy: boolean;
  ext: Promise<boolean> | null;
  gen: number;
  retuneT: number;
}
/** wave_ym_start / wave_ym_more (ym.rs) */
interface DcYmBatch { session?: string | null; batch?: string | null; tracks?: MwTrack[] }
/** «Регулировка волны»: the side sheet */
interface DcTune { open: boolean; layer: { close(): void } | null; back: HTMLElement | null; t: number }
/** feeds_home of one service: when it came, or the request on its way */
interface DcCache { at: number; shelves: MwShelf[]; job?: Promise<MwShelf[]> }
/** The collections sheet. */
interface DcSheet { svc: string; cache: Map<string, DcCache>; open: boolean; }
/** A shelf's tracks, for its play button and its track cards. */
interface DcShelfRec { title: string; s: string; tracks: MwTrack[] }
/** feeds_open: a collection page */
interface DcColData { title: string; tracks: MwTrack[]; shelves: MwShelf[] }
/** A release or a related artist on an artist page. */
interface DcArtistCard { kind?: string; s?: string; id?: string | number; t?: string; sub?: string; art?: string | null }
/** artist_profile (artist.rs): Spotify's public artist card, or Deezer's when Spotify has none. */
interface DcArtistData {
  id?: string | number;
  name?: string;
  header?: string;
  avatar?: string;
  color?: string;
  monthly?: number;
  followers?: number;
  rank?: number;
  verified?: boolean;
  top?: (MwTrack & { plays?: number })[];
  popular?: DcArtistCard[];
  albums?: DcArtistCard[];
  singles?: DcArtistCard[];
  related?: { name?: string; id?: string | number; art?: string | null }[];
  bio?: string;
  cities?: { city?: string; country?: string; n?: number }[];
  gallery?: string[];
  /** sp — Spotify, dz — Deezer */
  source?: string;
}
/** What a card knew about the artist before the page loaded. */
interface DcHint { s?: string; id?: string | number; art?: string | null }
interface DcColPage { type: "col"; c: MwCard; data: DcColData | null; err: string | null; key: string }
interface DcArtistPage { type: "artist"; name: string; hint: DcHint; data: DcArtistData | null; err: string | null; key: string; top: MwTrack[]; request: number }
/** A page of #v-discover; Back goes down the stack. */
type PersonalMix=ReturnType<OwnWaveRuntime["collections"]>[number];
interface DcPersonalPage { type:"personal"; id:CollectionId; mix:PersonalMix; key:string }
type DcPage = DcColPage | DcArtistPage | DcPersonalPage;
/** link_resolve (link.rs) */
interface DcLink { service?: string; title?: string; tracks?: MwTrack[] }
interface DcApi {
  WV: DcWave;
  HS: DcSheet;
  DC: { stack: DcPage[]; from: string };
  waveCfg(): DcWaveCfg;
  waveSource(): string;
  hsLoad(id: string, force?: boolean): Promise<void>;
  hsSet(open: boolean): void;
  paintCollections(): void;
  dcRender(): void;
  shelvesHTML(shelves: MwShelf[] | null | undefined): string;
  mixBatch(src: string, first: boolean): Promise<MwTrack[]>;
  waveFilter(list: MwTrack[] | null | undefined, soft?: boolean): MwTrack[];
}

declare global {
  interface Window {
    /** the wave settings sheet */
    tuneSet?: (open: boolean) => void;
    /** the hooks app.js calls, each behind typeof */
    wave2Start?: () => Promise<void>;
    wave2Extend?: () => Promise<boolean>;
    waveNoteStart?: (tr: MwTrack | null | undefined) => void;
    waveNoteEnd?: (tr: MwTrack | null | undefined, finished: boolean) => void;
    openArtistPage?: (name: unknown, hint?: DcHint) => Promise<void>;
    openCollection?: (c: MwCard | null | undefined) => Promise<void>;
    /** a music link dropped, pasted or typed: plays it */
    openLink?: (url: unknown) => Promise<void>;
    /** app.js, when an account signs in or out: its tab of the sheet is read again (no id — every tab) */
    hsForget?: (id?: string) => void;
    /** app.js: the home hero follows the player */
    paintHero?: () => void;
    /** search.ts renders its shelves with shelvesHTML: the cards answer this module's click handler */
    MWDISC?: DcApi;
  }
}

export function initDiscover(): void {
if(typeof S==="undefined"||typeof setTrack!=="function")return;
const ownWave=createLocalWave(()=>paintWaveUI());
const waveWord=(ru:string,en:string)=>LANG==="ru"?ru:en;

/* ───────────────────────── helpers ───────────────────────── */
const $=(id:string)=>document.getElementById(id);
const fill=(k:string,vars?:Record<string,unknown>)=>{let s=t(k);for(const [a,b] of Object.entries(vars||{}))s=s.split("{"+a+"}").join(String(b));return s};
const shuffled=<T>(a:T[]):T[]=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j]!,a[i]!]}return a};
const pick=<T>(a:T[])=>a[Math.floor(Math.random()*a.length)]!;
const nfmt=(n:number|string|null|undefined)=>{n=+n!||0;try{return new Intl.NumberFormat(LANG==="ru"?"ru-RU":"en-US",n>=1e5?{notation:"compact",maximumFractionDigits:1}:{}).format(n)}catch(_){return String(n)}};
const errText=(e:unknown)=>String(e&&(e as {message?:unknown}).message||e||"").replace(/^Error:\s*/,"").slice(0,180);
const ICON=(n:string,sz?:number)=>`<span class="material-symbols-rounded"${sz?` style="font-size:${sz}px"`:""} aria-hidden="true">${n}</span>`;
const img=(u:unknown,cls?:string)=>{const s=cssUrlRaw(u);return s?`<img${cls?` class="${cls}"`:""} src="${esc(s)}" alt="" loading="lazy" decoding="async" draggable="false">`:""};
const safeColor=(c:unknown)=>/^#[0-9a-f]{3,8}$/i.test(String(c||""))?c:"";
const addTracks=(list:MwTrack[]|null|undefined)=>(list||[]).forEach(x=>{if(x&&!TRACKS.some(y=>sameTrack(y,x)))TRACKS.push(x)});
const artistKey=(a:string|undefined)=>MWM.fold(sprPrimary(a||"")).trim();
const hasCyr=(x:MwTrack)=>/[\u0400-\u04FF]/.test(`${x.t||""} ${x.a||""}`);
async function call<T=unknown>(cmd:string,args:Record<string,unknown>){
 if(!TAURI)throw new Error(t("dc.desktop"));
 return await inv<T>(cmd,args)}
async function searchOn(src:string,q:string):Promise<MwTrack[]>{
 if(!TAURI||!q)return [];
 try{const r=await inv<{tracks?:MwTrack[]}>("api_search",{query:String(q).trim(),services:[src]});return (r?.tracks||[]).filter(x=>x&&x.s===src)}
 catch(_){return []}}
async function radioOn(src:string,id:unknown):Promise<MwTrack[]>{
 if(!TAURI||!id)return [];
 try{const r=await inv<MwTrack[]>("api_radio",{service:src,id:String(id)});return Array.isArray(r)?r:[]}
 catch(_){return []}}

/* ═════════════════════════ My Wave 2.0 ═════════════════════════ */
const WV:DcWave={src:"",session:null,batch:null,seeds:[],cur:null,seen:new Set(),skipA:new Map(),liked:[],played:[],
 busy:false,ext:null,gen:0,retuneT:0};
function waveCfg():DcWaveCfg{
 if(!S.x.wave||typeof S.x.wave!=="object")S.x.wave={};
 const w=S.x.wave as DcWaveCfg;
 if(!["auto","ym","ytm","sc","dz"].includes(w.src))w.src="auto";
 if(!["default","favorite","discover","popular"].includes(w.div))w.div="default";
 if(!["all","active","fun","calm","sad"].includes(w.mood))w.mood="all";
 if(!["any","russian","not-russian","without-words"].includes(w.lang))w.lang="any";
 return w}
const ymReady=()=>{const s=svc("ym");return !!(s.conn&&s.on)};
const srvOk=(id:string)=>id==="ym"?ymReady():!!(svc(id).on&&svc(id).conn);
/* Yandex first: its rotor is the one recommender here that knows the user. */
function waveSource(){
 const w=waveCfg();
 if(w.src!=="auto"&&srvOk(w.src))return w.src;
 if(ymReady())return "ym";
 return ["ytm","sc","dz"].find(srvOk)||""}
const waveFallback=(not:string)=>["ytm","sc","dz"].find(id=>id!==not&&srvOk(id))||"";
const waveLive=()=>PLAYCTX.key==="wave"&&!!S.current&&S.current.mode!=="empty";

/* ── Yandex rotor ── */
function ymSeeds(){
 const w=waveCfg(),s=["user:onyourwave"];
 if(w.mood!=="all")s.push("settingMoodEnergy:"+w.mood);
 if(w.div!=="default")s.push("settingDiversity:"+w.div);
 if(w.lang!=="any")s.push("settingLanguage:"+w.lang);
 return s}
const ymRef=(x:MwTrack|null|undefined)=>x&&x.s==="ym"&&x.id?(x.alid?`${x.id}:${x.alid}`:String(x.id)):"";
/* What makes the rotor adapt: started, finished, skipped (with seconds). */
function feedback(kind:string,tr?:MwTrack|null,played?:number|null){
 if(WV.src!=="ym"||!TAURI)return Promise.resolve();
 return Promise.resolve(inv("wave_ym_feedback",{session:WV.session,batch:WV.batch,seeds:WV.seeds,kind,
  track:tr?(ymRef(tr)||null):null,played:played==null?null:Math.max(0,Math.round(+played||0))}))
  .catch(e=>console.warn("wave feedback:",errText(e)))}
async function ymBatch(fresh:boolean){
 if(fresh||!WV.session){
  WV.seeds=ymSeeds();
  const b=await inv<DcYmBatch>("wave_ym_start",{seeds:WV.seeds,queue:WV.played.length?WV.played.slice(-20):null});
  WV.session=b?.session||null;WV.batch=b?.batch||null;
  return take(waveFilter(b?.tracks||[],true),40)}
 const b=await inv<DcYmBatch>("wave_ym_more",{session:WV.session,seeds:WV.seeds,queue:WV.played.slice(-30)});
 if(b?.session)WV.session=b.session;
 if(b?.batch)WV.batch=b.batch;
 return take(waveFilter(b?.tracks||[],true),40)}

/* ── the mixed wave (no Yandex): radios of the user's own seeds ── */
/* `soft` (Yandex) trusts the recommender and only drops what must never play;
   the mixed wave also keeps clear of recent history, of artists skipped twice
   and — for "Unfamiliar" — of artists the user already loves. */
function waveFilter(list:MwTrack[]|null|undefined,soft?:boolean){
 const w=waveCfg();
 const recent=soft?null:new Set(HISTORY.slice(0,60).map(h=>h.tr&&MWM.key(h.tr)).filter(Boolean));
 const favA=!soft&&w.div==="discover"?new Set(FAV_ARTISTS.map(artistKey).concat(favTracks().map(x=>artistKey(x.a)))):null;
 const per=new Map<string,number>(),keys=new Set<string>(),out:MwTrack[]=[];
 for(const x of list||[]){
  if(!x||!x.id||x.mode==="empty"||x.s==="local")continue;
  if(isDisliked(x)||!playOn(x.s))continue;
  const k=MWM.key(x);
  if(keys.has(k)||WV.seen.has(k)||(recent&&recent.has(k)))continue;
  const a=artistKey(x.a);
  if((WV.skipA.get(a)||0)>=2)continue;
  if(favA&&favA.has(a))continue;
  const n=per.get(a)||0;if(!soft&&n>=2)continue;
  per.set(a,n+1);keys.add(k);out.push(x)}
 return soft?out:spread(langPref(out,w.lang))}
function take(list:MwTrack[],n:number){const out=list.slice(0,n);out.forEach(x=>WV.seen.add(MWM.key(x)));return out}
function langPref(list:MwTrack[],lang:string){
 if(lang!=="russian"&&lang!=="not-russian")return list;
 const want=lang==="russian",a=list.filter(x=>hasCyr(x)===want),b=list.filter(x=>hasCyr(x)!==want),out:MwTrack[]=[];
 while(a.length||b.length){for(let i=0;i<4&&a.length;i++)out.push(a.shift()!);if(b.length)out.push(b.shift()!)}
 return out}
/* The same artist never twice in a row. */
function spread(list:MwTrack[]){
 const out:MwTrack[]=[],rest=list.slice();
 while(rest.length){
  const last=out.length?artistKey(out[out.length-1]!.a):"";
  let i=rest.findIndex(x=>artistKey(x.a)!==last);if(i<0)i=0;
  out.push(rest.splice(i,1)[0]!)}
 return out}
function pickSeeds(n:number){
 const cur:MwTrack[]=waveLive()?[S.current!]:[];
 const favs=shuffled(favTracks().filter(x=>!isDisliked(x)));
 const hist=shuffled(HISTORY.slice(0,30).map(h=>h.tr).filter(x=>x&&x.mode!=="empty"&&!isDisliked(x)) as MwTrack[]);
 const pool=[...cur,...shuffled(WV.liked.slice(-8)).slice(0,2),...favs.slice(0,8),...hist.slice(0,6)];
 const out:MwTrack[]=[],keys=new Set<string>();
 for(const x of pool){const k=MWM.key(x);if(keys.has(k))continue;keys.add(k);out.push(x);if(out.length>=n)break}
 return out}
/* A seed from another service is matched onto the wave's one first. */
async function seedRadio(src:string,seed:MwTrack){
 let id=seed.s===src?String(seed.id):"";
 if(!id){
  const hits=await searchOn(src,`${sprPrimary(seed.a||"")} ${MWM.core(seed.t||"")}`);
  const best=hits.map(h=>({h,m:MWM.of(seed,h)})).filter(o=>o.m!=null).sort((a,b)=>b.m!-a.m!)[0];
  /* No copy of this very song there: the artist's best-known one is a fair seed. */
  const sameA=hits.find(h=>artistKey(h.a)===artistKey(seed.a));
  id=String((best?.h||sameA||{} as MwTrack).id||"")}
 if(!id)return [];
 return (await radioOn(src,id)).filter(x=>!(String(x.id)===id&&x.s===src))}
async function artistSeed(src:string,name:string){
 const hits=await searchOn(src,name);
 const h=hits.find(x=>artistKey(x.a)===artistKey(name))||hits[0];
 return h?radioOn(src,h.id):[]}
const MOOD_Q={
 active:{ru:["энергичная музыка","бодрые хиты","музыка для тренировки"],en:["energetic workout music","upbeat dance hits","pump up songs"]},
 fun:{ru:["весёлые песни","танцевальные хиты","песни для хорошего настроения"],en:["feel good songs","happy pop hits","good vibes songs"]},
 calm:{ru:["спокойная музыка","расслабляющая музыка","музыка для души"],en:["chill vibes","calm acoustic","relaxing indie"]},
 sad:{ru:["грустные песни","меланхоличные песни","песни о расставании"],en:["sad songs","melancholic indie","heartbreak songs"]},
 all:{ru:["новинки музыки","русские хиты"],en:["new music friday","indie discoveries"]}};
const NOWORDS={active:"instrumental workout",fun:"upbeat instrumental",calm:"ambient instrumental",sad:"sad piano instrumental",all:"lofi instrumental beats"};
function moodQueries(w:DcWaveCfg,bare:boolean){
 const lang=w.lang==="russian"?"ru":w.lang==="not-russian"?"en":(LANG==="ru"&&Math.random()<.5?"ru":"en");
 const out:string[]=[];
 if(w.lang==="without-words")out.push(NOWORDS[w.mood as keyof typeof NOWORDS]||NOWORDS.all);
 else if(w.mood!=="all"){const qs=shuffled(MOOD_Q[w.mood as keyof typeof MOOD_Q][lang]);out.push(qs[0]!,qs[1]!)}
 if(w.div==="popular")out.push((lang==="ru"?"хиты ":"top hits ")+new Date().getFullYear());
 if(bare)out.push(...MOOD_Q.all[lang]);
 return out.filter(Boolean)}
/* YouTube Music has curated mood playlists; for a chosen mood they beat a
   text search by a mile. Best effort, a few seconds at most. */
const YTM_MOOD:Record<string,RegExp|undefined>={active:/энерг|трениров|спорт|workout|energ|pump/i,fun:/вечерин|party|хорош|feel ?good|happy|весел|весёл/i,
 calm:/спокой|chill|relax|расслаб|сон|sleep|focus|сосредот|calm/i,sad:/грус|sad|melanch|меланх|heartbr/i};
async function ytmMoodTracks(mood:string):Promise<MwTrack[]>{
 const re=YTM_MOOD[mood];if(!re)return [];
 const job=(async()=>{
  const home=await hsShelves("ytm");
  const cat=home.flatMap(sh=>sh.cards||[]).find(c=>c.kind==="browse"&&re.test(c.t||""));
  if(!cat)return [];
  const page=await inv<{shelves?:MwShelf[]}>("feeds_open",{service:"ytm",kind:"browse",id:cat.id,lang:LANG});
  const lists=(page?.shelves||[]).flatMap(sh=>sh.cards||[]).filter(c=>c.kind==="playlist"||c.kind==="album");
  const two=shuffled(lists).slice(0,2);
  const got=await Promise.all(two.map(c=>inv<{tracks?:MwTrack[]}>("feeds_open",{service:"ytm",kind:c.kind,id:c.id,lang:LANG})!.then(o=>o?.tracks||[]).catch(()=>[])));
  return shuffled(got.flat())})();
 return Promise.race([job.catch(()=>[]),new Promise<MwTrack[]>(r=>setTimeout(()=>r([]),7000))])}
async function mixBatch(src:string,first:boolean){
 const w=waveCfg();
 const seeds=pickSeeds(w.mood!=="all"?2:(first?4:3));
 const jobs=seeds.map(sd=>seedRadio(src,sd));
 if(seeds.length<2&&FAV_ARTISTS.length)jobs.push(artistSeed(src,pick(FAV_ARTISTS)));
 for(const q of moodQueries(w,!seeds.length&&!FAV_ARTISTS.length))jobs.push(searchOn(src,q));
 if(src==="ytm"&&w.mood!=="all"&&w.lang!=="without-words")jobs.push(ytmMoodTracks(w.mood));
 const lists=(await Promise.all(jobs.map(j=>Promise.resolve(j).catch(()=>[])))).filter(l=>l&&l.length);
 const mixed:MwTrack[]=[],max=Math.max(0,...lists.map(l=>l.length));
 for(let i=0;i<max;i++)for(const l of lists)if(l[i])mixed.push(l[i]!);
 let out=waveFilter(mixed).slice(0,first?30:20);
 /* A few familiar songs keep the wave recognisably "yours". */
 const every=w.div==="favorite"?3:w.div==="default"?6:0;
 if(every&&out.length){
  const fresh=new Set(HISTORY.slice(0,15).map(h=>h.tr&&MWM.key(h.tr)));
  const anchors=shuffled(favTracks().filter(x=>playOn(x.s)&&!isDisliked(x)&&!WV.seen.has(MWM.key(x))&&!fresh.has(MWM.key(x))&&!(waveLive()&&sameTrack(x,S.current))));
  const res:MwTrack[]=[];out.forEach((x,i)=>{if(i&&i%every===0&&anchors.length)res.push(anchors.shift()!);res.push(x)});
  out=res}
 return take(out,out.length)}

/* ── the hooks app.js calls ── */
async function wave2Start(){
 if(WV.busy)return;
 const src=waveSource();
 if(!src){toast(t("wv.none"));return}
 WV.busy=true;const gen=++WV.gen;
 const btn=$("start");btn?.setAttribute("aria-busy","true");paintWaveUI();
 try{
  await ensureStreamPort();
  WAVE_SESSION_PLAYED.clear();
  Object.assign(WV,{session:null,batch:null,seeds:[],cur:null,seen:new Set(),skipA:new Map(),played:[]});
  let list:MwTrack[]=[];
  WV.src=src;
  if(src==="ym"){
   try{list=await ymBatch(true)}catch(e){console.warn("ym wave:",errText(e))}
   if(!list.length){toast(t("wv.ym.fail"),5200);WV.src=waveFallback("ym")}}
  if(!list.length&&WV.src)list=await mixBatch(WV.src,true);
  if(gen!==WV.gen)return;
  if(!list.length){WV.src="";return startWaveLegacy()}
  WAVE=list.slice();addTracks(list);
  if(WV.src==="ym")await Promise.race([feedback("radioStarted"),new Promise(r=>setTimeout(r,1500))]);
  await setTrack(list[0]!,true,true,"wave");
  if(fp.dataset.open==="true")renderFPBody();
 }catch(e){console.error("wave:",e);toast(t("wave.empty"))}
 finally{WV.busy=false;btn?.removeAttribute("aria-busy");paintWaveUI()}}
function wave2Extend(){
 if(WV.ext)return WV.ext;
 const context=PLAYCTX,generation=WV.gen;
 WV.ext=(async()=>{
  try{
   const src=WV.src||waveSource();if(!src)return false;
   let fresh:MwTrack[]=[];
   if(src==="ym"){
    try{fresh=await ymBatch(false)}catch(e){console.warn("ym wave more:",errText(e))}
    if(!fresh.length&&S.current?.s==="ym")fresh=take(waveFilter(await radioOn("ym",S.current.id),true),30);
    if(!fresh.length){const fb=waveFallback("ym");if(fb)fresh=await mixBatch(fb,false)}}
   else fresh=await mixBatch(src,false);
   if(!fresh.length||generation!==WV.gen||context!==PLAYCTX||PLAYCTX.key!=="wave")return false;
   fresh.forEach(x=>{WAVE.push(x);queue.push(x)});addTracks(fresh);
   if(WAVE.length>400)WAVE.splice(0,WAVE.length-400);
   if(fp.dataset.open==="true")renderFPBody();
   return true}
  catch(e){console.warn("wave extend:",e);return false}
  finally{WV.ext=null}})();
 return WV.ext}
function waveNoteStart(tr:MwTrack|null|undefined){
 if(!tr)return;
 if(WV.cur&&!sameTrack(WV.cur,tr))waveNoteEnd(WV.cur,false);
 WV.cur=tr;WV.seen.add(MWM.key(tr));
 const r=ymRef(tr);if(r){WV.played.push(r);if(WV.played.length>60)WV.played.shift()}
 feedback("trackStarted",tr);
 paintWaveUI()}
function waveNoteEnd(tr:MwTrack|null|undefined,finished:boolean){
 if(!tr||!WV.cur||!sameTrack(WV.cur,tr))return;
 const played=Math.max(0,Math.round(+S.pos||0));
 WV.cur=null;
 /* A stream that died at 0:02 also "ends"; only a real listen counts. */
 if(finished&&played<Math.min(30,(+tr.d!||60)*.5))finished=false;
 if(finished){
  WV.liked.push(tr);if(WV.liked.length>30)WV.liked.shift();
  feedback("trackFinished",tr,played||+tr.d!||0)}
 else{
  /* Skipped inside half a minute: that artist is not welcome right now. */
  if(played<30){const a=artistKey(tr.a);WV.skipA.set(a,(WV.skipA.get(a)||0)+1)}
  feedback("skip",tr,played)}}
/* A new mood or source rebuilds what is queued, not what is playing. */
function waveRetune(){
 clearTimeout(WV.retuneT);
 WV.retuneT=setTimeout(async()=>{
  if(!waveLive())return;
  const gen=++WV.gen,src=waveSource();if(!src)return;
  let list:MwTrack[]=[];
  try{
   if(src==="ym"){WV.src="ym";list=await ymBatch(true);if(list.length)feedback("radioStarted")}
   else{WV.src=src;list=await mixBatch(src,false)}
  }catch(e){console.warn("wave retune:",errText(e))}
  if(gen!==WV.gen||!waveLive()||!list.length)return;
  list=list.filter(x=>!sameTrack(x,S.current));
  queue=list.slice();WAVE=[S.current!,...list];addTracks(list);
  if(fp.dataset.open==="true")renderFPBody();
  paintWaveUI();toast(t("wv.restart"))},650)}

/* ── wave UI on the home screen ──
   The hero says what is actually happening: the brand line while nothing
   plays, the track and "now on your wave" while the wave plays, and "now
   playing" for anything else — the old screen kept saying "Silence. The field
   waits." over a playing track. Tuning lives in an MD3 side sheet with plain
   radio lists instead of a popover of pills and a row of mood buttons. */
const WV_DEF:Record<string,string>={src:"auto",div:"default",mood:"all",lang:"any"};
const WV_ROWS:Record<"div"|"mood"|"lang",[string,string][]>={
 div:[["default","balance"],["favorite","favorite"],["discover","explore"],["popular","trending_up"]],
 mood:[["all","all_inclusive"],["active","bolt"],["fun","sentiment_very_satisfied"],["calm","spa"],["sad","rainy"]],
 lang:[["any","translate"],["russian","record_voice_over"],["not-russian","language"],["without-words","piano"]]};
const optName=(k:string,v:string|undefined)=>k==="src"?(v==="auto"?t("wv.src.auto"):svc(v).name)
 :k==="div"?(v==="default"?t("wv.any"):t("wv.div."+v))
 :k==="mood"?(v==="all"?t("wv.any"):t("wv.mood."+v))
 :(v==="any"?t("wv.lang.any"):t("wv.lang."+v));
const optSub=(k:string,v:string)=>k==="src"?t(v==="auto"?"wv.src.auto.s":v==="ym"?"wv.src.ym.s":"wv.src.mix.s")
 :k==="lang"?"":t(`wv.${k}.${v}.s`);
/* Non-default settings in words, for the kicker and the sheet header. */
function waveTags(){
 const w=waveCfg(),out:(string|undefined)[]=[];
 for(const k of ["mood","div","lang"])if(w[k]!==WV_DEF[k])out.push(optName(k,w[k]));
 return out}
const waveCustom=()=>{const w=waveCfg();return Object.keys(WV_DEF).some(k=>w[k]!==WV_DEF[k])};
function waveLine(){
 const src=waveLive()&&WV.src?WV.src:waveSource();
 if(!src)return {src:"",txt:t("wv.none")};
 const name=svc(src).name;
 return {src,txt:src==="ym"?fill("wv.from",{s:name}):(pickSeeds(1).length?fill("wv.mix",{s:name}):`${t("wv.cap")} · ${name}`)}}
function waveHint(){paintHero()}
const EQ_BARS=`<span class="hero-eq" aria-hidden="true"><b></b><b></b><b></b><b></b></span>`;
let focusNextArt: string|null|undefined;
function paintFocusWave(){
 const cfg=ownWave.settings(),group=$("focus-wave-character");
 const chosen=cfg.discovery<=24?0:cfg.discovery>=76?100:48;
 group?.querySelectorAll<HTMLButtonElement>("[data-focus-character]").forEach(b=>{
  b.disabled=cfg.mode!=="meowave";b.setAttribute("aria-pressed",String(Number(b.dataset.focusCharacter)===chosen));
 });
 const next=$("focus-wave-next-row");
 if(!next)return;
 const tr=queue.find(x=>x&&x.mode!=="empty");
 const section=$("focus-wave-next");if(section)section.hidden=!tr;
 const displayArt=tr?(window.mwPresentationArt?.(tr)||tr.art||""):"";
 const sig=tr?JSON.stringify([trackKey(tr),tr.t,tr.a,!!tr.fav,isDisliked(tr),LANG]):"empty:"+LANG;
 if(next.dataset.signature===sig&&focusNextArt===displayArt)return;
 next.dataset.signature=sig;focusNextArt=displayArt;
 if(!tr){next.innerHTML=`<p class="ph">${esc(t("q.none"))}</p>`;return}
 next.innerHTML=`<button type="button" class="focus-wave-next-media row" data-track="${esc(tr.id)}" data-svc="${esc(tr.s)}"><span class="art" ${coverStyle(displayArt,tr.l1,tr.l2)}></span><span class="focus-wave-next-copy meta"><b>${esc(tr.t||"—")}</b><small>${esc(tr.a||"")}${tr.s==="local"?" · "+esc(t("pulse.device")):""}</small></span></button>
 <div class="focus-wave-feedback"><button type="button" class="focus-wave-feedback-btn" data-fav="${esc(tr.id)}" data-svc="${esc(tr.s)}" aria-pressed="${!!tr.fav}" aria-label="${esc(t("act.fav"))}">${ICON("thumb_up",21)}</button>
 <button type="button" class="focus-wave-feedback-btn" data-wave-dislike="1" aria-pressed="${isDisliked(tr)}" aria-label="${esc(t("np.dislike"))}">${ICON("thumb_down",21)}</button></div>`;
}
function paintHero(){
 if(S.view==="home")paintCollections();
 const hero=$("hero");if(!hero)return;
 paintFocusWave();
 const tr=S.current!,has=!!tr&&tr.mode!=="empty",live=has&&waveLive();
 const state=has?(live?"wave":"track"):"idle",cfg=ownWave.settings(),source=ownWave.modeAvailable()?"local":"";
 const localAdd=$("hero-local-empty");if(localAdd)localAdd.hidden=has||TRACKS.some(x=>x?.s==="local"&&x.mode!=="empty");
 hero.dataset.state=state;hero.dataset.playing=String(!!S.playing);
 const h=$("hero-t"),p=$("hero-s"),k=$("wavehint"),nx=$("hero-next");
 const key=`${state}|${has?trackKey(tr):""}|${LANG}|${source}|${cfg.mode}`;
 if(h&&p&&hero.dataset.key!==key){
  hero.dataset.key=key;
  if(state==="idle"){h.textContent=t("home.t");p.textContent=ownWave.status()}
  else{h.textContent=tr.t||"—";p.textContent=tr.a||"—"}
  h.title=state==="idle"?"":h.textContent;
 }
 if(p&&state==="idle"){const status=ownWave.status();if(p.textContent!==status)p.textContent=status}
 if(k){
  let html,ready=ownWave.modeAvailable();
  if(state==="wave")html=`${EQ_BARS}<span>${esc(ownWave.status(document.documentElement.hasAttribute("data-mobile")))}</span>`;
  else if(state==="track"){const s=tr._resolvedSvc||tr.s;html=`<span class="wv-src">${SVC_ICONS[s!]||""}</span><span>${esc(t("wv.now"))} · ${esc(svc(s).name||"")}</span>`}
  else html=`<span>${esc(cfg.mode==="meowave"?waveWord("Волна Meowave","Meowave Wave"):waveWord("Волна сервисов","Service Wave"))}</span>`;
  if(k.dataset.html!==html){k.dataset.html=html;k.innerHTML=html}
  k.dataset.ready=String(ready)}
 if(nx){
  const up=state==="wave"?(typeof queue!=="undefined"&&queue.find(x=>x&&!sameTrack(x,tr))):null;
  const txt=up?`${t("wv.next")}: ${up.a?up.a+" — ":""}${up.t||""}`:state==="track"&&!source?waveWord("Источники волны недоступны","Wave sources unavailable"):"";
  if(nx.textContent!==txt)nx.textContent=txt;
  nx.hidden=!txt}
 const cover=$("pulse-current-cover") as HTMLButtonElement|null;
 if(cover){
  cover.hidden=!has;
  const u=has?cssUrlRaw(window.mwPresentationArt?.(tr)||tr.art):"";
  if(cover.dataset.art!==u){cover.dataset.art=u;cover.style.backgroundImage=u?`url("${u.replace(/"/g,"%22")}")`:""}
  cover.dataset.empty=String(!u);cover.setAttribute("aria-label",t("pulse.player")+(has&&tr.t?": "+tr.t:""));
 }
 const st=$("start") as HTMLButtonElement|null;
 if(st){
  const blocked=!ownWave.modeAvailable();st.disabled=false;
  st.title=blocked?ownWave.status():"";
  const [ic,lab]=blocked?["hub",waveWord("Источники волны","Wave sources")]:
   ownWave.isExhausted()?["restart_alt",waveWord("Новая волна","New wave")]:
   state==="wave"?(S.playing?["pause",t("np.pause")]:["play_arrow",t("wv.resume")]):
   ["graphic_eq",t("home.start")];
  const sig=ic+"|"+lab;
  if(st.dataset.sig!==sig){st.dataset.sig=sig;st.innerHTML=`${ICON(ic,20)}<span>${esc(lab)}</span>`}
  st.dataset.wave=live&&S.playing?"on":"off"}
 const sk=$("hero-skip");if(sk)sk.hidden=state!=="wave"||ownWave.isExhausted()||cfg.mode!=="meowave";
 const tb=$("wv-tune");if(tb)tb.dataset.custom=String(cfg.mode!=="meowave"||cfg.discovery!==48||cfg.diversity!==70||!cfg.sources.includes("local"))}
function paintWaveUI(){paintHero();tunePaint()}

/* ── «Регулировка волны»: MD3 side sheet (bottom sheet on a phone) ── */
const TUNE:DcTune={open:false,layer:null,back:null,t:0};
function tuneBuild(){
 let el=$("wvs");if(el)return el;
 el=document.createElement("div");
 el.id="wvs";el.className="wvs-wrap";el.hidden=true;el.inert=true;el.dataset.open="false";
 el.innerHTML=`<div class="wvs-scrim" data-wvs-close></div>
  <aside class="wvs" role="dialog" aria-modal="true" aria-labelledby="wvs-t" tabindex="-1">
   <i class="wvs-handle" aria-hidden="true"></i>
   <header class="wvs-head">
    <div class="wvs-htxt"><h2 id="wvs-t"></h2><p class="wvs-sub" id="wvs-sub"></p></div>
    <button class="m3i" data-wvs-close id="wvs-x">${ICON("close",22)}</button>
   </header>
   <div class="wvs-look"><button class="wt-li" type="button" id="wave-look-open" aria-haspopup="dialog" aria-controls="pulse-wave-settings" aria-expanded="false"><span class="wt-lead">${ICON("palette",22)}</span><span class="wt-txt"><b></b><small></small></span>${ICON("chevron_right",20)}</button></div>
   <div class="wvs-body" id="wvs-body"></div>
   <footer class="wvs-foot">
    <button class="m3b m3b-outlined" id="wvs-reset">${ICON("restart_alt",18)}<span></span></button>
    <button class="m3b m3b-filled" id="wvs-go"><span></span></button>
   </footer>
  </aside>`;
 document.body.appendChild(el);
 el.addEventListener("click",e=>{
  if((e.target as Element).closest("[data-wvs-close]")){tuneSet(false);return}
  const look=(e.target as Element).closest<HTMLElement>("#wave-look-open");if(look){window.MWPulseLook?.openFrom(look);return}
  const o=(e.target as Element).closest<HTMLElement>("[data-wvk]");if(o?.dataset.wvk==="mode"){
   ownWave.setSettings({mode:o.dataset.wvv==="service"?"service":"meowave"});return}
  if((e.target as Element).closest("#wvs-reset")){ownWave.reset();return}
  if((e.target as Element).closest("#wvs-go")){if(!ownWave.modeAvailable())return;const live=waveLive()&&!ownWave.isExhausted();tuneSet(false);if(!live)void ownWave.start()}});
 el.addEventListener("change",e=>{
  const input=e.target as HTMLInputElement|HTMLSelectElement;
  const cfg=ownWave.settings(),seeds=cfg.seeds;
  if(input.id==="wave-source-local"){ownWave.setSettings({sources:(input as HTMLInputElement).checked?["local"]:[]});return}
  if(input.id==="wave-discovery"||input.id==="wave-diversity"){ownWave.setSettings(input.id==="wave-discovery"?{discovery:Number(input.value)}:{diversity:Number(input.value)});return}
  const split=(s:string)=>s.split(",").map(x=>x.trim()).filter(Boolean).slice(0,20);
  if(input.id==="wave-seed-artist")ownWave.setSettings({seeds:{...seeds,artists:split(input.value)}});
  if(input.id==="wave-seed-genre")ownWave.setSettings({seeds:{...seeds,genres:split(input.value)}});
  if(input.id==="wave-seed-track")ownWave.setSettings({seeds:{...seeds,tracks:input.value?[input.value]:[]}});
 });
 el.addEventListener("input",e=>{
  const input=e.target as HTMLInputElement;
  if(input.id==="wave-discovery"||input.id==="wave-diversity"){
   const val=document.getElementById(input.id+"-value");if(val)val.textContent=input.value+"%";
  }
 });
 el.addEventListener("keydown",e=>{
  if(e.key==="Tab"){
   const tabbables=[...el.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled),summary")].filter(x=>x.getClientRects().length);
   const first=tabbables[0],last=tabbables.at(-1),sheet=el.querySelector(".wvs");
   if(first&&last&&e.shiftKey&&(document.activeElement===first||document.activeElement===sheet)){e.preventDefault();last.focus()}
   else if(first&&last&&!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
   return
  }
  if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
  const li=(e.target as Element).closest?.<HTMLElement>(".wt-li");if(!li)return;
  const all=[...el.querySelectorAll<HTMLElement>("button.wt-li:not(:disabled)")],i=all.indexOf(li)+(e.key==="ArrowDown"?1:-1);
  if(all[i]){e.preventDefault();all[i].focus()}});
 /* Bottom-sheet drag on a phone: pull the handle down to close. */
 const sheet=el.querySelector<HTMLElement>(".wvs")!;let drag:{y0:number;id:number;dy:number}|null=null;
 sheet.addEventListener("pointerdown",e=>{
  if(!matchMedia("(max-width:700px)").matches||!(e.target as Element).closest(".wvs-handle,.wvs-head")||(e.target as Element).closest("button"))return;
  drag={y0:e.clientY,id:e.pointerId,dy:0};try{sheet.setPointerCapture(e.pointerId)}catch(_){}});
 sheet.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;drag.dy=Math.max(0,e.clientY-drag.y0);sheet.style.transform=`translate3d(0,${drag.dy}px,0)`;sheet.style.transition="none"});
 const end=()=>{if(!drag)return;const dy=drag.dy;drag=null;sheet.style.transition="";sheet.style.transform="";if(dy>90)tuneSet(false)};
 sheet.addEventListener("pointerup",end);sheet.addEventListener("pointercancel",end);
 return el}
function tuneRows(){
 const cfg=ownWave.settings();
 const mode=(m:"meowave"|"service",label:string,sub:string)=>
  `<button class="wt-li" role="radio" aria-checked="${cfg.mode===m}" data-wvk="mode" data-wvv="${m}"><span class="wt-lead">${ICON(m==="meowave"?"graphic_eq":"hub",22)}</span><span class="wt-txt"><b>${esc(label)}</b><small>${esc(sub)}</small></span><span class="wt-radio" aria-hidden="true"></span></button>`;
 let html=`<section class="wt-sec"><h3 class="wt-h">${esc(waveWord("Режим волны","Wave mode"))}</h3>
  <div class="wt-list" role="radiogroup" aria-label="${esc(waveWord("Режим волны","Wave mode"))}">
   ${mode("meowave",waveWord("Волна Meowave","Meowave Wave"),waveWord("Персональный подбор из подключённых источников","Personal mix from connected sources"))}
   ${mode("service",waveWord("Волна сервисов","Service Wave"),waveWord("Официальное радио сервисов пока не подключено","Official provider radio is not connected yet"))}
  </div></section><p id="wave-runtime-status" class="wt-now" role="status">${esc(ownWave.status())}</p>`;
 if(cfg.mode==="service")return html+`<section class="wt-sec"><h3 class="wt-h">${esc(waveWord("Радио сервисов","Provider radio"))}</h3><div class="wt-list">${["ym","ytm","sc","dz","sp","am","vk"].map(id=>`<button type="button" class="wt-li" disabled><span class="wt-lead">${SVC_ICONS[id]||ICON("music_note",18)}</span><span class="wt-txt"><b>${esc(svc(id).name||id)}</b><small>${esc(waveWord("Нет доступного официального радио","No authorized radio available"))}</small></span></button>`).join("")}</div></section>`;
 const local=ownWave.choices(),count=local.filter(x=>x.ready&&!x.disliked).length;
 const unavailable=`<section class="wt-sec"><details class="wt-unavailable" id="wave-unavailable"><summary><span>${esc(waveWord("Недоступные сервисы (7)","Unavailable services (7)"))}</span></summary><div class="wt-list">${["sp","ym","ytm","sc","dz","am","vk"].map(id=>`<button type="button" disabled class="wt-li"><span class="wt-lead">${SVC_ICONS[id]||ICON("music_note",18)}</span><span class="wt-txt"><b>${esc(svc(id).name||id)}</b><small>${esc(id==="sp"?waveWord("Метаданные, не звук","Metadata, not playback"):waveWord("Воспроизведение не подтверждено","Playback unavailable"))}</small></span></button>`).join("")}</div></details></section>`;
 html+=unavailable;
 html+=`<section class="wt-sec"><h3 class="wt-h">${esc(waveWord("Дополнительный источник","Optional source"))}</h3>
  <div class="wt-list"><label class="wt-li"><span class="wt-lead">${ICON("folder_open",22)}</span><span class="wt-txt"><b>${esc(t("lib.loc"))}</b><small>${esc(waveWord("Только по вашему выбору · доступно: ","Opt in only · available: ")+count)}</small></span>
   <input type="checkbox" id="wave-source-local" ${cfg.sources.includes("local")?"checked":""} aria-label="${esc(t("lib.loc"))}"></label></div></section>`;
 const slider=(id:string,label:string,v:number)=>`<label class="wt-wave-range wt-txt" for="${id}"><b>${esc(label)} <output id="${id}-value">${v}%</output></b><input type="range" id="${id}" min="0" max="100" step="1" value="${v}"></label>`;
 const chosen=cfg.discovery<=24?0:cfg.discovery>=76?100:48;
 html+=`<section class="wt-sec" id="focus-wave-character"><h3 class="wt-h">${esc(waveWord("Характер","Character"))}</h3><div class="wt-list"><div class="focus-wave-segment" role="group" aria-label="${esc(t("pulse.character"))}">${([0,48,100] as const).map((value,i)=>`<button type="button" data-focus-character="${value}" aria-pressed="${value===chosen}">${esc(t(["pulse.familiar","pulse.balance","pulse.discover"][i]!))}</button>`).join("")}</div>${slider("wave-discovery",waveWord("Знакомое → Новое","Familiar → New"),cfg.discovery)}${slider("wave-diversity",waveWord("Разнообразие","Diversity"),cfg.diversity)}</div></section>`;
 const opts=local.slice(0,150).map(x=>`<option value="${esc(waveKey(x))}" ${cfg.seeds.tracks.includes(waveKey(x))?"selected":""}>${esc((x.artist?x.artist+" · ":"")+(x.title||"—"))}</option>`).join("");
 html+=`<section class="wt-sec"><h3 class="wt-h">${esc(waveWord("Предпочтения","Seeds"))}</h3><div class="wt-list">
  <label class="wt-txt wt-wave-range" for="wave-seed-artist"><b>${esc(waveWord("Артисты (через запятую)","Artists (comma separated)"))}</b><input id="wave-seed-artist" type="text" value="${esc(cfg.seeds.artists.join(", "))}" maxlength="320"></label>
  <label class="wt-txt wt-wave-range" for="wave-seed-genre"><b>${esc(waveWord("Жанры из тегов","Genres from tags"))}</b><input id="wave-seed-genre" type="text" value="${esc(cfg.seeds.genres.join(", "))}" maxlength="320"></label>
  <label class="wt-txt wt-wave-range" for="wave-seed-track"><b>${esc(waveWord("Трек для подбора","Seed track"))}</b><select id="wave-seed-track"><option value="">${esc(waveWord("Не выбран","None"))}</option>${opts}</select></label></div></section>`;
 return html;
}
function tuneNow(){return ""}
function tunePaint(){
 const el=$("wvs");if(!el||el.hidden)return;
 const body=$("wvs-body")!,st=body.scrollTop,html=tuneNow()+tuneRows();
 const focused=document.activeElement as HTMLElement|null;
 const f=focused?.closest?.("[data-wvk]") as HTMLElement|null|undefined;
 const preset=focused?.closest<HTMLElement>("[data-focus-character]");
 const fk=f?`[data-wvk="${f.dataset.wvk}"][data-wvv="${f.dataset.wvv}"]`:preset?`[data-focus-character="${preset.dataset.focusCharacter}"]`:"";
 const fid=focused&&body.contains(focused)?focused.id:"";
 const typed=focused instanceof HTMLInputElement&&focused.type==="text"?{
  value:focused.value,start:focused.selectionStart,end:focused.selectionEnd}:null;
 const cache=body as HTMLElement&{_waveHtml?:string};
 if(cache._waveHtml!==html){
  const expanded=body.querySelector<HTMLDetailsElement>("#wave-unavailable")?.open;
  cache._waveHtml=html;body.innerHTML=html;
  const details=body.querySelector<HTMLDetailsElement>("#wave-unavailable");if(details)details.open=expanded??!ownWave.settings().sources.length;
  body.scrollTop=st;
  const restore=fid?document.getElementById(fid):fk?body.querySelector<HTMLElement>(fk):null;
  if(restore){restore.focus({preventScroll:true});
   if(typed&&restore instanceof HTMLInputElement){restore.value=typed.value;
    if(typed.start!==null&&typed.end!==null)try{restore.setSelectionRange(typed.start,typed.end)}catch{}}
  }
 }
 const look=$("wave-look-open") as HTMLButtonElement|null;
 if(look){look.disabled=!window.MWPulseLook;look.querySelector(".wt-txt b")!.textContent=waveWord("Вид волны","Wave appearance");look.querySelector(".wt-txt small")!.textContent=waveWord("Стиль, цвет и свечение","Style, color and glow");}
 $("wvs-t")!.textContent=t("wv.sheet");
 $("wvs-sub")!.textContent=t("wv.sheet.s");
 $("wvs-x")!.setAttribute("aria-label",t("snk.close"));$("wvs-x")!.title=t("snk.close");
 const rs=$("wvs-reset") as HTMLButtonElement;rs.querySelector("span:last-child")!.textContent=t("wv.reset");rs.disabled=false;
 const run=$("wvs-go") as HTMLButtonElement;run.disabled=!ownWave.modeAvailable();
 run.querySelector("span")!.textContent=waveLive()&&!ownWave.isExhausted()?t("wv.done"):t("home.start")}
function tuneSet(open:boolean){
 const el=tuneBuild();open=!!open;
 if(open===TUNE.open)return;
 TUNE.open=open;clearTimeout(TUNE.t);
 $("wv-tune")?.setAttribute("aria-expanded",String(open));
 if(open){
  TUNE.back=document.activeElement as HTMLElement|null;
  el.hidden=false;el.inert=false;tunePaint();void el.offsetWidth;el.dataset.open="true";
  TUNE.layer={close:()=>tuneSet(false)};window.MW3?.layer.push(TUNE.layer);
  document.documentElement.dataset.wvs="open";
  requestAnimationFrame(()=>el.querySelector<HTMLElement>(".wvs")?.focus({preventScroll:true}))}
 else{
  if($("wave-look-open")?.getAttribute("aria-expanded")==="true")window.MWPulseLook?.closeIfOpen();
  el.dataset.open="false";el.inert=true;window.MW3?.layer.drop(TUNE.layer!);TUNE.layer=null;
  delete document.documentElement.dataset.wvs;
  TUNE.t=setTimeout(()=>{if(!TUNE.open)el.hidden=true},360);
  const b=TUNE.back;TUNE.back=null;if(b&&b.isConnected)try{b.focus({preventScroll:true})}catch(_){}}}
function setWaveOpt(k:string,v:string){
 const w=waveCfg();if(w[k]===v)return;
 w[k]=v;save();paintWaveUI();
 if(waveLive())waveRetune()}
function waveReset(){
 if(!waveCustom())return;
 Object.assign(waveCfg(),WV_DEF);save();paintWaveUI();
 if(waveLive())waveRetune()}

/* In-flow local collections. Stable tab links read the actual library state.
   Covers use ONLY the already decoded local art cache, not provider URLs. */
let collectionsSignature="",collectionsPending=false;
function localCollectionArt(tracks:readonly MwTrack[]):string[]{
 const covers:string[]=[];
 for(const tr of tracks){
  if(tr.s!=="local")continue;
  const url=window.MWLocalArt?.get(tr);
  if(url?.startsWith("blob:")&&!covers.includes(url)){covers.push(url);if(covers.length===4)break}
 }
 return covers
}
function paintCollections(){
 if(S.view!=="home"||collectionsPending)return;
 collectionsPending=true;requestAnimationFrame(()=>{collectionsPending=false;if(S.view==="home")renderCollections()})
}
const collectionInfo=(id:CollectionId)=>{
 const info={
  repeat:["На повторе","On repeat","Любимые треки и повторные прослушивания.","Favorites and repeat listens.","repeat"],
  rediscover:["Вернуться","Rediscover","Из истории: не включали не меньше недели.","From history, last selected at least a week ago.","history"],
  taste:["В вашем вкусе","Your taste","Другие сохранённые треки знакомых исполнителей.","Other saved tracks by familiar artists.","graphic_eq"],
  discover:["Открытия","Discoveries","Сохранённые треки, которых ещё нет в вашей истории.","Saved tracks you haven't selected yet.","explore"]
 }[id]!;
 return {title:waveWord(info[0]!,info[1]!),desc:waveWord(info[2]!,info[3]!),icon:info[4]!};
};
const collectionCount=(mix:PersonalMix)=>{
 const a=mix.playable.length,b=mix.metadata.length;
 if(b)return waveWord(`${a} доступно · ${b} в списке`,`${a} playable · ${b} listed`);
 return waveWord(`${a} ${a%100>=11&&a%100<=14?"треков":a%10===1?"трек":a%10>=2&&a%10<=4?"трека":"треков"}`,`${a} ${a===1?"track":"tracks"}`);
};
function renderCollections(){
 const grid=$("focus-collections-grid");if(!grid)return;
 const mixes=ownWave.collections();
 const groups=mixes.map(mix=>({id:mix.id,...collectionInfo(mix.id),caption:collectionCount(mix),
  art:localCollectionArt(mix.playable.map(x=>x.track))}));
 const layout=$("focus-collections-layout");if(layout)layout.hidden=!groups.length;
 grid.classList.toggle("focus-collections-empty",!groups.length);
 const signature=JSON.stringify([LANG,groups]);if(signature===collectionsSignature)return;
 const active=document.activeElement?.closest<HTMLElement>("[data-personal-collection]")?.dataset.personalCollection;
 collectionsSignature=signature;
 grid.innerHTML=groups.length?groups.map(g=>`<button type="button" class="focus-collection-card" data-kind="${g.id}" data-personal-collection="${g.id}" title="${esc(g.desc)}"><span class="focus-collection-cover focus-collection-art" data-art-count="${g.art.length}">${ICON(g.icon,30)}${g.art.length?`<span class="focus-collection-mosaic">${g.art.map(url=>img(url)).join("")}</span>`:""}</span><span class="focus-collection-copy"><b>${esc(g.title)}</b><small>${esc(g.caption)}</small></span></button>`).join(""):`<div class="focus-personal-empty"><b>${esc(waveWord("Ваши подборки появятся здесь","Your mixes will appear here"))}</b><p>${esc(waveWord("Сохраняйте треки и плейлисты. Meowave подберёт музыку по вашей медиатеке и истории.","Save tracks and playlists. Meowave will make mixes from your library and history."))}</p><button type="button" class="btn" data-personal-library>${esc(waveWord("Медиатека","Library"))}</button></div>`;
 if(active)grid.querySelector<HTMLElement>(`[data-personal-collection="${active}"]`)?.focus({preventScroll:true});
}

/* Optional provider collection disclosure: no wheel/touch interception,
   no duplicate data source or background catalogue prefetch. */
const HS:DcSheet={svc:"",cache:new Map(),open:false};
const CARDS=new Map<string,{c:MwCard;shelf:string|null}>(),SHELVES=new Map<string,DcShelfRec>();let CARD_N=0,SHELF_N=0;
const KIND_IC:Record<string,string|undefined>={track:"music_note",album:"album",playlist:"queue_music",radio:"radio",chart:"leaderboard",browse:"explore",artist:"person"};
const KIND_N:{ru:Record<string,string>;en:Record<string,string>;[lang:string]:Record<string,string>|undefined}={ru:{album:"Альбом",playlist:"Плейлист",radio:"Радио",chart:"Чарт",browse:"Подборка",artist:"Артист",track:"Трек"},
 en:{album:"Album",playlist:"Playlist",radio:"Radio",chart:"Chart",browse:"Collection",artist:"Artist",track:"Track"}};
const kindName=(k:string|undefined)=>(KIND_N[LANG]||KIND_N.en)[k!]||"";
const shortName=(id:string)=>({ym:LANG==="ru"?"Яндекс":"Yandex",ytm:"YouTube",sc:"SoundCloud",dz:"Deezer",am:"Apple"} as Record<string,string|undefined>)[id]||svc(id).name;
function trim(map:Map<string,unknown>,max:number){if(map.size<=max)return;let n=map.size-Math.floor(max*.75);for(const k of map.keys()){map.delete(k);if(--n<=0)break}}
function regCard(c:MwCard,shelf:string|null){const k="c"+(++CARD_N);CARDS.set(k,{c,shelf});trim(CARDS,6000);return k}
function regShelf(sh:MwShelf){
 const k="s"+(++SHELF_N);
 SHELVES.set(k,{title:sh.title||"",s:sh.s||"",tracks:(sh.cards||[]).filter(c=>c&&c.kind==="track"&&c.track).map(c=>c.track!)});
 trim(SHELVES,800);return k}
// A search/connection flag is not an authorized feed capability. There is
// deliberately no registered official provider collection adapter here.
function hsServices():string[]{return []}
function hsTabs(){
 const el=$("hs-tabs");if(!el)return;
 const list=hsServices();
 if(!list.includes(HS.svc))HS.svc=list[0]||"";
 const sig=list.join(",")+"|"+HS.svc+"|"+LANG;
 if(el.dataset.sig===sig)return;el.dataset.sig=sig;
 el.innerHTML=list.map(id=>`<button class="hs-tab" role="tab" data-hstab="${id}" aria-selected="${id===HS.svc}" title="${esc(svc(id).name)}">${SVC_ICONS[id]||""}<span>${esc(shortName(id))}</span></button>`).join("")}
async function hsShelves(id:string,force?:boolean):Promise<MwShelf[]>{
 const c=HS.cache.get(id);
 if(!force&&c&&Date.now()-c.at<20*60*1000)return c.shelves;
 if(c&&c.job&&!force)return c.job;
 const job=call<MwShelf[]>("feeds_home",{service:id,lang:LANG}).then(sh=>{
  const shelves=Array.isArray(sh)?sh:[];HS.cache.set(id,{at:Date.now(),shelves});return shelves})
  .catch(e=>{HS.cache.delete(id);throw e});
 HS.cache.set(id,{at:0,shelves:[],job});
 return job}
const stateBox=(icon:string,title:string,sub?:string,btns?:string)=>`<div class="hs-state">${ICON(icon,24)}<b>${esc(title)}</b>${sub?`<small>${esc(sub)}</small>`:""}${btns||""}</div>`;
async function hsLoad(id:string,force?:boolean){
 const body=$("hs-body");if(!body)return;
 if(!hsServices().includes(id)){
  body.dataset.svc="";
  body.innerHTML=stateBox("cloud_off",waveWord("Подборки сервисов недоступны","Provider collections unavailable"),waveWord("Официальное подключение подборок пока не подтверждено. Подборки Meowave доступны выше.","No authorized collection integration is available yet. Meowave collections are available above."));return
 }
 HS.svc=id;hsTabs();
 body.dataset.svc=id;
 const cached=HS.cache.get(id);
 if(!(cached&&cached.at&&!force))body.innerHTML=`<div class="hs-state is-load">${ICON("progress_activity",22)}<span>${esc(t("hs.load"))}</span></div>`;
 try{
  const shelves=await hsShelves(id,force);
  if(HS.svc!==id)return;
  body.innerHTML=shelvesHTML(shelves,true);icons();
 }catch(e){
  if(HS.svc!==id)return;
  const msg=errText(e);
  const tok=id==="ym"&&/не подключена|token|401|403/i.test(msg);
  body.innerHTML=stateBox("cloud_off",t("hs.err"),tok?t("hs.ymtok"):msg,
   `<span class="hs-state-act"><button class="btn" data-hsretry>${ICON("refresh",16)}<span>${esc(t("hs.retry"))}</span></button></span>`)}}
function shelvesHTML(shelves:MwShelf[]|null|undefined,grid=false){
 const out=(shelves||[]).map(sh=>shelfHTML(sh,grid)).filter(Boolean);
 return out.length?out.join(""):stateBox("inbox",t("hs.empty"))}
function shelfHTML(sh:MwShelf,grid=false){
 const cards=(sh&&sh.cards||[]).filter(c=>c&&c.id&&c.t);
 if(!cards.length)return "";
 const k=regShelf(sh);
 const pills=!grid&&cards.every(c=>c.kind==="browse"&&!c.art);
 const tracks=SHELVES.get(k)!.tracks.length;
 const head=`<div class="hs-head">${sh.title?`<h3>${esc(sh.title)}</h3>`:"<span></span>"}
  ${tracks?`<button class="ic sm hs-shplay" data-shplay="${k}" title="${esc(t("dv.play"))}" aria-label="${esc(t("dv.play"))}">${ICON("play_arrow",18)}</button>`:""}
  ${pills||grid?"":`<span class="hs-nav"><button class="ic sm" data-hsscroll="-1" aria-label="prev">${ICON("chevron_left",18)}</button><button class="ic sm" data-hsscroll="1" aria-label="next">${ICON("chevron_right",18)}</button></span>`}</div>`;
 const inner=pills
  ?`<div class="hs-pills">${cards.map(c=>pillHTML(c,k)).join("")}</div>`
  :`<div class="hs-row">${cards.map(c=>cardHTML(c,k,grid)).join("")}</div>`;
 return `<section class="hs-shelf${pills?" is-pills":""}">${sh.title||!pills?head:""}${inner}</section>`}
function cardHTML(c:MwCard,sk:string|null,grid=false){
 const k=regCard(c,sk);
 const art=grid?"":c.art||c.track?.art||"";
 const cc=safeColor(c.color);
 const go=c.kind==="track"?"play_arrow":c.kind==="artist"?"person":"arrow_forward";
 return `<button class="hs-card${c.kind==="artist"?" is-artist":""}" data-card="${k}" data-kind="${esc(c.kind)}" title="${esc(c.t)}">`
  +`<span class="hs-art"${cc?` style="--cc:${cc}"`:""}>${ICON(KIND_IC[c.kind!]||"library_music",28)}${img(art)}<i class="hs-go">${ICON(go,20)}</i></span>`
  +`<b>${esc(c.t)}</b>${c.sub?`<small>${esc(c.sub)}</small>`:`<small>${esc(kindName(c.kind))}</small>`}
  ${c.kind==="artist"?`<small class="artist-card-source">${esc(svc(c.s).name||c.s||"")}${c.s!=="sp"?" · "+esc(waveWord("Поиск по имени","Name lookup")):""}</small>`:""}</button>`}
function pillHTML(c:MwCard,sk:string){
 const k=regCard(c,sk),cc=safeColor(c.color);
 return `<button class="hs-pill" data-card="${k}"${cc?` style="--cc:${cc}"`:""}>${esc(c.t)}</button>`}
function onCard(k:string):void|Promise<void>{
 const rec=CARDS.get(k);if(!rec)return;
 const {c,shelf}=rec;
 if(c.kind==="track"&&c.track){
  const sh=SHELVES.get(shelf!);
  const list=sh&&sh.tracks.length?sh.tracks:[c.track];
  const key="x:sh:"+(shelf||k);
  xlistSet(key,sh?.title||t("hs.t"),list);
  setTrack(list.find(x=>sameTrack(x,c.track))||c.track,true,false,key);return}
 if(c.kind==="artist")return openArtistPage(c.t,{s:c.s,id:c.id,art:c.art});
 openCollection(c)}
function playShelf(k:string){
 const sh=SHELVES.get(k);if(!sh||!sh.tracks.length)return;
 const key="x:sh:"+k;xlistSet(key,sh.title||t("hs.t"),sh.tracks);
 setTrack(sh.tracks[0]!,true,false,key)}
function hsSet(open:boolean){
 const sh=$("hsheet"),toggleEl=$("hs-toggle"),content=$("hs-content"),body=$("hs-body");
 if(!sh||!content||!body)return;
 HS.open=!!open;
 if(!HS.open&&content.contains(document.activeElement))toggleEl?.focus({preventScroll:true});
 content.hidden=!HS.open;content.inert=!HS.open;body.inert=!HS.open;
 sh.dataset.open=String(HS.open);
 toggleEl?.setAttribute("aria-expanded",String(HS.open));
 if(HS.open){hsTabs();if(body.dataset.svc!==HS.svc||!body.hasChildNodes())void hsLoad(HS.svc)}
}
function hsTab(id:string|undefined){
 if(!id)return;
 HS.svc=id;hsTabs();
 if(!HS.open)hsSet(true);else void hsLoad(id)
}
function hsHint(){const tabs=$("hs-tabs");if(tabs)tabs.setAttribute("aria-label",waveWord("Сервисы","Services"))}
function hsInit(){
 const button=$("hs-toggle"),body=$("hs-body"),grid=$("focus-collections-grid");
 if(!button||!body||!grid)return;
 hsSet(false);hsHint();paintCollections();
 const section=$("focus-collections"),layout=$("focus-collections-layout") as HTMLButtonElement|null;
 if(section&&layout)mountCollectionLayout(section,layout,()=>LANG);
 button.addEventListener("keydown",e=>{if(e.code==="Space")e.stopPropagation()});
 button.addEventListener("click",()=>hsSet(!HS.open));
 grid.addEventListener("click",e=>{
  if(!(e.target instanceof Element))return;
  if(e.target.closest("[data-personal-library]")){go("library");return}
  const id=e.target.closest<HTMLElement>("[data-personal-collection]")?.dataset.personalCollection;
  if(id)void openPersonalCollection(id as CollectionId);
 });
 /* Broken artwork falls back to the original collection icon. */
 for(const id of ["hs-body","dcbody","focus-collections-grid"])$(id)?.addEventListener("error",e=>{
  if(!(e.target instanceof HTMLImageElement))return;
  const mosaic=e.target.closest<HTMLElement>(".focus-collection-mosaic");
  const hero=e.target.closest<HTMLElement>(".dc-artist .dc-hero");
  if(hero&&e.target.closest(".dc-hero-img"))hero.classList.remove("has-header");
  e.target.remove();
  if(mosaic){const cover=mosaic.parentElement,n=mosaic.childElementCount;if(cover)cover.dataset.artCount=String(n);if(!n)mosaic.remove()}
 },true)
}

/* ═════════════════ collection and artist pages ═════════════════ */
const DC:{stack:DcPage[];from:string}={stack:[],from:"home"};
const dcTop=()=>DC.stack[DC.stack.length-1]||null;
function dcGo(st:DcPage){
 if(S.view!=="discover"){DC.from=S.view||"home";DC.stack=[]}
 DC.stack.push(st);if(DC.stack.length>30)DC.stack.shift();
 if(typeof fp!=="undefined"&&fp.dataset.open==="true"&&typeof closeFP==="function")closeFP();
 go("discover");
 const v=$("v-discover");if(v)v.scrollTop=0;
 dcRender();
 if(st.type==="artist")$("dcbody")?.querySelector<HTMLElement>("[data-dcback]")?.focus({preventScroll:true});
}
function dcBack(){
 DC.stack.pop();
 if(!DC.stack.length){go(DC.from&&DC.from!=="discover"?DC.from:"home");return}
 dcRender();const v=$("v-discover");if(v)v.scrollTop=0}
function dcRender(){
 const st=dcTop(),body=$("dcbody");if(!st||!body)return;
 const active=document.activeElement,restore=st.type==="artist"&&body.dataset.artistPage===st.key&&active instanceof HTMLElement&&body.contains(active)
  ?["data-dcback","data-dcplay","data-dcshuffle","data-dcfollow","data-dcbio","data-dcretry"].find(a=>active.hasAttribute(a)):undefined;
 if(st.type==="artist")body.dataset.artistPage=st.key;else delete body.dataset.artistPage;
 body.innerHTML=st.type==="artist"?artistHTML(st):st.type==="personal"?personalHTML(st):colHTML(st);
 if(restore&&document.activeElement===document.body)(body.querySelector<HTMLElement>("["+restore+"]")||body.querySelector<HTMLElement>("[data-dcback]"))?.focus({preventScroll:true});
 icons()}
const backBtn=()=>`<button class="btn dc-back" data-dcback>${ICON("arrow_back",16)}<span>${esc(t("dv.back"))}</span></button>`;
const loadingBox=()=>`<div class="hs-state is-load">${ICON("progress_activity",22)}<span>${esc(t("dv.load"))}</span></div>`;
const errBox=(msg:string)=>stateBox("error",t("dv.err"),msg,`<span class="hs-state-act"><button class="btn" data-dcretry>${ICON("refresh",16)}<span>${esc(t("hs.retry"))}</span></button></span>`);
const sec=(title:string,inner:string,nav?:boolean)=>`<section class="dc-sec hs-shelf"><div class="hs-head"><h3>${esc(title)}</h3>${nav?`<span class="hs-nav"><button class="ic sm" data-hsscroll="-1" aria-label="prev">${ICON("chevron_left",18)}</button><button class="ic sm" data-hsscroll="1" aria-label="next">${ICON("chevron_right",18)}</button></span>`:""}</div>${inner}</section>`;
async function openPersonalCollection(id:CollectionId){
 const existing=ownWave.collections().find(x=>x.id===id);if(!existing)return;
 const st:DcPersonalPage={type:"personal",id,mix:existing,key:"x:personal:"+id};
 dcGo(st);
 // Only already-imported native paths are checked, on explicit page entry.
 // No network request or provider method is used to populate the page.
 await ownWave.refreshCollectionPaths();
 if(dcTop()===st&&S.view==="discover"){
  st.mix=ownWave.collections().find(x=>x.id===id)||{id,playable:[],metadata:[]};
  dcRender()
 }
}
function personalHTML(st:DcPersonalPage){
 const {mix,id}=st,info=collectionInfo(id);
 const covers=localCollectionArt(mix.playable.map(x=>x.track));
 const art=covers[0]||"";
 const rows=mix.playable.map((x,i)=>{
  const tr=x.track,cover=window.MWLocalArt?.get(tr);
  return `<button type="button" class="focus-personal-row" data-personal-play="${i}"><span class="focus-personal-art">${cover?.startsWith("blob:")?img(cover):ICON("music_note",21)}</span><span class="focus-personal-copy"><b>${esc(tr.t||"—")}</b><small>${esc(tr.a||"—")}</small></span>${ICON("play_arrow",19)}</button>`
 }).join("");
 const metadata=mix.metadata.map(x=>`<div class="focus-personal-row focus-personal-listed"><span class="focus-personal-art">${ICON("music_note",21)}</span><span class="focus-personal-copy"><b>${esc(x.track.t||"—")}</b><small>${esc(x.track.a||"—")} · ${esc(svc(x.track.s).name||x.track.s||"")}</small></span>${ICON("block",17)}</div>`).join("");
 return `<header class="dc-head">${backBtn()}<div class="dc-head-in"><span class="dc-cover">${ICON(info.icon,44)}${img(art)}</span><div class="dc-meta"><small class="dc-kind">Meowave</small><h1>${esc(info.title)}</h1><p>${esc(info.desc)}</p><span class="dc-count" data-pc-count>${esc(collectionCount(mix))}</span>${rows?`<div class="dc-actions"><button type="button" class="primary" data-personal-all>${ICON("play_arrow",18)}<span>${esc(waveWord("Слушать доступные","Play available"))}</span></button></div>`:""}</div></div></header>
  <div class="focus-personal-detail">${rows?`<h3>${esc(waveWord("Доступно для воспроизведения","Available to play"))}</h3>${rows}`:""}
  ${metadata?`<h3>${esc(waveWord("Только список треков","Saved metadata only"))}</h3><p>${esc(waveWord("Это сохранённые названия. Подключение для воспроизведения пока недоступно.","These are saved track details. Playback is not available."))}</p>${metadata}`:""}
  ${!metadata&&!rows?stateBox("inbox",waveWord("Подборка пока пуста","This mix is empty")):""}</div>`;
}
async function personalPlay(index:number){
 const st=dcTop();if(!st||st.type!=="personal")return;
 const first=st.mix.playable[index];if(!first)return;
 const current=S.current;
 await ownWave.refreshCollectionPaths();
 if(dcTop()!==st||S.view!=="discover"||current!==S.current)return;
 const ready=new Map<string,MwTrack>(ownWave.choices().filter(x=>x.ready&&!x.disliked&&playOn(x.track.s)).map(x=>[waveKey(x),x.track] as const));
 const tracks:MwTrack[]=[];for(const x of st.mix.playable){const tr=ready.get(waveKey(x));if(tr)tracks.push(tr)}
 if(!tracks.some(x=>sameTrack(x,first.track))){
  toast(waveWord("Трек больше недоступен","Track is no longer available"));
  st.mix=ownWave.collections().find(x=>x.id===st.id)||{id:st.id,playable:[],metadata:[]};dcRender();return;
 }
 // Only the verified subset enters the ordinary local queue/context.
 // Metadata-only rows have no playback handler and never enter XLISTS.
 xlistSet(st.key,collectionInfo(st.id).title,tracks);
 await setTrack(ready.get(waveKey(first))!,true,false,st.key);
}

async function openCollection(c:MwCard|null|undefined){
 if(!c)return;
 const st:DcColPage={type:"col",c,data:null,err:null,key:`x:col:${c.s}:${c.kind}:${c.id}`};
 dcGo(st);
 await colLoad(st)}
async function colLoad(st:DcColPage){
 const c=st.c;st.err=null;
 try{
  let d:Partial<DcColData>|undefined;
  if(c.s==="sp"){
   const r=await call<MwTrack[]>("spotify_public_playlist_tracks",{urlOrId:`spotify:${c.kind==="album"?"album":"playlist"}:${c.id}`});
   d={title:c.t,tracks:(r||[]).map(x=>({...x,art:x.art||c.art||null,al:x.al||(c.kind==="album"?c.t:"")})),shelves:[]}}
  else d=await call<Partial<DcColData>>("feeds_open",{service:c.s,kind:c.kind,id:String(c.id),lang:LANG});
  st.data={title:d?.title||c.t||"",tracks:(d?.tracks||[]).filter(x=>x&&x.id),shelves:Array.isArray(d?.shelves)?d.shelves:[]};
  if(st.data.tracks.length)xlistSet(st.key,st.data.title||c.t||t("hs.t"),st.data.tracks);
 }catch(e){st.err=errText(e)}
 if(dcTop()===st)dcRender()}
function colHTML(st:DcColPage){
 const c=st.c,d=st.data;
 const art=c.art||d?.tracks?.find(x=>x.art)?.art||"";
 const n=d?.tracks?.length||0;
 const bg=cssUrl(art);
 let html=`<header class="dc-head">${bg?`<div class="dc-head-bg" style="background-image:url('${bg}')" aria-hidden="true"></div>`:""}${backBtn()}
  <div class="dc-head-in">
   <span class="dc-cover">${ICON(KIND_IC[c.kind!]||"library_music",44)}${img(art)}</span>
   <div class="dc-meta">
    <small class="dc-kind">${SVC_ICONS[c.s!]||""}<span>${esc(svc(c.s).name)}${kindName(c.kind)?" · "+esc(kindName(c.kind)):""}</span></small>
    <h1>${esc(d?.title||c.t||"")}</h1>
    ${c.sub?`<p>${esc(c.sub)}</p>`:""}
    ${n?`<span class="dc-count">${n} ${esc(t("tracks"))}</span>`:""}
    ${n?`<div class="dc-actions"><button class="primary" data-dcplay>${ICON("play_arrow",18)}<span>${esc(t("dv.play"))}</span></button>`
     +`<button class="btn" data-dcshuffle>${ICON("shuffle",17)}<span>${esc(t("dv.shuffle"))}</span></button>`
     +`<button class="btn" data-dcsave>${ICON("library_add",17)}<span>${esc(t("dv.save"))}</span></button></div>`:""}
   </div></div></header>`;
 if(st.err)return html+errBox(st.err);
 if(!d)return html+loadingBox();
 const rows=n?`<div class="rows dc-rows" data-listctx="${esc(st.key)}">${d.tracks.map(x=>row(x)).join("")}</div>`:"";
 const shelves=d.shelves.length?`<div class="dc-shelves">${d.shelves.map(sh=>shelfHTML(sh)).join("")}</div>`:"";
 return html+(rows||shelves?rows+shelves:stateBox("inbox",t("hs.empty")))}
function libArtist(name:string){
 const f=MWM.fold(name).trim();if(!f)return null;
 return artistList().find(a=>MWM.fold(a.name).trim()===f)||null}
let artistPageSeq=0;
function artistIdentityHint(h:DcHint):string|null{
 return h.s==="sp"&&h.id!=null&&String(h.id).trim()?String(h.id):null;
}
async function openArtistPage(name:unknown,hint?:DcHint){
 const nm=String(name||"").trim();if(!nm)return;
 if(!TAURI)return legacyOpenArtist(nm);
 // Use the entire displayed provider name, and a distinct playback context
 // for every opened page. A late same-name result cannot replace another
 // artist's visible tracks or the queue behind its Play button.
 const h=hint||{};
 const key="x:ar:"+String(h.s||"name")+":"+String(h.id||"")+":"+ ++artistPageSeq;
 const st:DcArtistPage={type:"artist",name:nm,hint:h,data:null,err:null,key,top:[],request:0};
 dcGo(st);
 await artistLoad(st)
}
async function artistLoad(st:DcArtistPage){
 const request=++st.request,h=st.hint,spId=artistIdentityHint(h);
 st.err=null;st.top=[];
 try{
  // The installed provider command accepts only an exact Spotify ID. A
  // non-Spotify card explicitly tells the user its profile is a name lookup.
  const d=await call<DcArtistData>("artist_profile",{name:st.name,spId});
  if(request!==st.request)return;
  if(!d||!d.name)throw new Error(waveWord("Сведения об артисте не найдены.","No artist information was found."));
  // A native fallback may return a different provider by name. Do not
  // present that as the exact Spotify card the user chose.
  if(spId&&((d.source&&d.source!=="sp")||(d.id!=null&&String(d.id)!==spId)))
   throw new Error(waveWord("Выбранный артист не подтверждён источником. Попробуйте ещё раз или найдите артиста по имени.","The selected provider could not confirm this artist. Retry or search by name."));
  st.data=d;
  st.top=Array.isArray(d.top)?d.top.filter(x=>x&&x.id&&x.s).map(x=>({...x,a:x.a||d.name})): [];
 }catch(e){if(request!==st.request)return;st.data=null;st.top=[];st.err=errText(e)}
 // Cache the result on its page. Only the visible page renders/registers
 // tracks in the playback bridge; a background result never mutates its list.
 if(dcTop()===st&&S.view==="discover")dcRender();
}
function artistLocalAlternative(st:DcArtistPage){
 const lib=libArtist(st.data?.name||st.name)||libArtist(st.name);
 if(!lib)return "";
 const label=waveWord("То же имя в вашей медиатеке","Same name in your library");
 return sec(label,`<div class="artist-local-alternative"><button type="button" class="btn" data-artpage="${esc(lib.name)}" data-artist-origin="library">${ICON("folder_open",18)} ${esc(lib.name)} · ${lib.list.length} ${esc(t("tracks"))}</button></div>`);
}
function artistHTML(st:DcArtistPage){
 const d:DcArtistData=st.data||{},h:DcHint=st.hint||{};
 const name=d.name||st.name,exact=!!artistIdentityHint(h);
 const source=d.source==="dz"?"Deezer":d.source==="sp"?"Spotify":"";
 const cover=d.header||d.avatar||h.art||"";
 const ava=d.avatar||h.art||"";
 const color=safeColor(d.color);
 const fav=FAV_ARTISTS.includes(name)||FAV_ARTISTS.includes(st.name);
 const stats=[d.monthly?fill("dv.monthly",{n:nfmt(d.monthly)}):"",
  !d.monthly&&d.followers?fill("dv.followers",{n:nfmt(d.followers)}):"",
  d.rank?fill("dv.rank",{n:d.rank}):""].filter(Boolean).join(" · ");
 let html=`<div class="dc-artist"${color?` style="--ac:${color}"`:""}>
  <header class="dc-hero${d.header?" has-header":""}">
   <div class="dc-hero-img" aria-hidden="true">${img(cover)}</div>
   <div class="dc-hero-fade" aria-hidden="true"></div>
   ${backBtn()}
   <div class="dc-hero-in">
    <span class="dc-ava">${ICON("person",40)}${img(ava)}</span>
    <div class="dc-hero-txt">
     ${d.verified?`<span class="dc-verified">${ICON("verified",17)}<span>${esc(t("dv.verified"))}</span></span>`:""}
     <h1>${esc(name)}</h1>
     ${!exact?`<small class="artist-lookup-note">${esc(waveWord("Сведения по имени","Profile by name"))}${source?" · "+esc(source):""}</small>`:""}
     ${stats?`<span class="dc-stats">${esc(stats)}</span>`:""}
    </div></div></header>`;
 if(!st.data){
  return html+(st.err?errBox(st.err)+artistLocalAlternative(st):loadingBox())+`</div>`;
 }
 const top=st.top;
 // Register the exact displayed data, including an empty result. All actions
 // and rows now use the same unique page context; XLists can evict older pages.
 const registered=listFor(st.key)||[];
 if(registered.length!==top.length||registered.some((tr,i)=>!sameTrack(tr,top[i])))xlistSet(st.key,name,top);
 html+=`<div class="dc-actions dc-bar">`
  +(top.length?`<button class="primary" data-dcplay>${ICON("play_arrow",18)}<span>${esc(t("dv.play"))}</span></button>`
   +`<button class="btn" data-dcshuffle>${ICON("shuffle",17)}<span>${esc(t("dv.shuffle"))}</span></button>`:"")
  +(top.length?`<button class="btn" data-dcradio>${ICON("radio",17)}<span>${esc(t("dv.radio"))}</span></button>`:"")
  +`<button class="btn${fav?" on":""}" data-dcfollow aria-pressed="${fav}" title="${esc(waveWord("Сохраняется имя артиста, а не идентификатор сервиса","Saved by artist name, not provider ID"))}">${ICON("favorite",17)}<span>${esc(fav?waveWord("Имя сохранено","Name saved"):waveWord("Сохранить имя","Save name"))}</span></button>`
  +`</div>`;
 if(top.length)html+=sec(t("dv.top"),`<div class="rows dc-rows dc-top" data-listctx="${esc(st.key)}">${top.slice(0,10).map(x=>row(x,x.plays?fill("dv.plays",{n:nfmt(x.plays as number)}):"")).join("")}</div>`);
 const rel=(arr:DcArtistCard[]|undefined,title:string)=>{
  const valid=Array.isArray(arr)?arr.filter(c=>c&&c.id&&c.t):[];
  return valid.length?sec(title,`<div class="hs-row">${valid.map(c=>cardHTML({kind:c.kind||"album",s:c.s||d.source||"sp",id:String(c.id),t:c.t||"",sub:c.sub||"",art:c.art||null},null)).join("")}</div>`,true):"";
 };
 html+=rel(d.popular,t("dv.popular"))+rel(d.albums,t("dv.albums"))+rel(d.singles,t("dv.singles"));
 const related=Array.isArray(d.related)?d.related.filter(r=>r&&r.id&&r.name):[];
 if(related.length)html+=sec(t("dv.related"),`<div class="hs-row">${related.map(r=>cardHTML({kind:"artist",s:d.source==="sp"?"sp":"dz",id:String(r.id||""),t:r.name,sub:"",art:r.art||null},null)).join("")}</div>`,true);
 const bio=String(d.bio||"").replace(/<[^>]+>/g,"").replace(/\s+\n/g,"\n").trim();
 const cities=Array.isArray(d.cities)?d.cities.filter(c=>c&&c.city).slice(0,5):[];
 const gal=Array.isArray(d.gallery)?d.gallery.filter(Boolean).slice(0,10):[];
 if(bio||cities.length||gal.length)html+=sec(t("dv.about"),`<div class="dc-about">`
  +(bio?`<div class="dc-biobox"><p class="dc-bio" id="dc-artist-bio" data-clamp="${bio.length>420?1:0}">${esc(bio)}</p>${bio.length>420?`<button class="btn ghost sm" data-dcbio aria-controls="dc-artist-bio" aria-expanded="false">${esc(t("dv.more"))}</button>`:""}</div>`:"")
  +(cities.length?`<div class="dc-cities"><b>${esc(t("dv.cities"))}</b>${cities.map(c=>`<span><em>${esc([c.city,c.country].filter(Boolean).join(", "))}</em><i>${nfmt(c.n)}</i></span>`).join("")}</div>`:"")
  +`</div>`+(gal.length?`<div class="dc-gallery">${gal.map(u=>`<span class="dc-gi">${img(u)}</span>`).join("")}</div>`:""));
 if(!top.length&&!bio&&!cities.length&&!gal.length&&!related.length&&![d.popular,d.albums,d.singles].some(arr=>Array.isArray(arr)&&arr.some(c=>c&&c.id&&c.t)))
  html+=stateBox("inbox",waveWord("Пока нет треков или релизов","No tracks or releases yet"),waveWord("Источник не вернул музыку для этого артиста. Можно вернуться к поиску.","The source returned no music for this artist. You can return to search."));
 html+=artistLocalAlternative(st);
 if(source)html+=`<small class="dc-src">${esc(fill("dv.src",{s:source}))}</small>`;
 return html+`</div>`}
function dcPlay(shuf:boolean){
 const st=dcTop();if(!st)return;
 const list=listFor(st.key)||[];if(!list.length)return;
 if(shuf&&!S.shuffle)setShuffle(true);
 const first=shuf?pick(list):list[0]!;
 setTrack(first,true,false,st.key)}
function dcSave(){
 const st=dcTop();if(!st||st.type!=="col")return;
 const list=listFor(st.key)||[];if(!list.length)return;
 importRows(list.map(x=>({...x})),null,st.data?.title||st.c.t||"Meowave",false)}
async function artistRadio(st:DcArtistPage){
 const top=(listFor(st.key)||[])[0];
 toast(t("dv.load"),1800);
 let list:MwTrack[]|null|undefined=[];
 try{
  if(top){
   let seed=top;
   if(top.s==="sp"){const rec=await sprResolve(top);if(rec)seed={...top,s:rec.s,id:rec.id}}
   if(seed.s!=="sp")list=await radioOn(seed.s!,seed.id)}
  if(!list.length)list=await searchRemote(`${st.name} radio`);
 }catch(_){}
 list=(list||[]).filter(x=>x&&!isDisliked(x)&&playOn(x.s));
 if(!list.length){toast(t("dv.err"));return}
 const key="x:arr:"+MWM.fold(st.name).trim();
 xlistSet(key,`${t("dv.radio")} · ${st.data?.name||st.name}`,list);
 setTrack(list[0]!,true,false,key)}
function dcFollow(btn:Element){
 const st=dcTop();if(!st||st.type!=="artist")return;
 const name=st.data?.name||st.name;
 const was=FAV_ARTISTS.includes(name)||FAV_ARTISTS.includes(st.name);
 if(was){if(FAV_ARTISTS.includes(name))toggleFavArtist(name);if(st.name!==name&&FAV_ARTISTS.includes(st.name))toggleFavArtist(st.name)}
 else toggleFavArtist(name);
 const on=!was;
 btn.classList.toggle("on",on);btn.setAttribute("aria-pressed",String(on));
 const s=btn.querySelector("span:last-child");if(s)s.textContent=on?waveWord("Имя сохранено","Name saved"):waveWord("Сохранить имя","Save name");
 waveHint()}
function dcRetry(){
 const st=dcTop();if(!st||st.type==="personal")return;
 st.err=null;st.data=null;dcRender();
 (st.type==="artist"?artistLoad(st):colLoad(st))}

/* The library and the player keep calling openArtist(); in the desktop app it
   now opens the full artist page, the library list stays a click away. */
const legacyOpenArtist=window.openArtist;
window.openArtist=function(name){
 if(!name)return;
 // A selected artist from private local files must not be sent to a remote
 // metadata service just to browse that artist's already available tracks.
 const local=libArtist(String(name));
 if(local?.list.some(tr=>tr.s==="local")){openLibraryArtist(local.name);return}
 if(!TAURI)return legacyOpenArtist(name);
 openArtistPage(name);
};

/* ═══════════════════ links: drag & drop, paste ═══════════════════ */
const LINK_RE=/^(https?:\/\/[^\s]+|spotify:[a-z]+:[A-Za-z0-9]+)$/i;
const MUSIC_HOST=/^(https?:\/\/)?([a-z0-9-]+\.)*(music\.youtube\.com|youtube\.com|youtu\.be|open\.spotify\.com|spotify\.link|music\.yandex\.(ru|com|by|kz|uz)|soundcloud\.com|on\.soundcloud\.com|deezer\.com|deezer\.page\.link|link\.deezer\.com)\b/i;
async function openLink(url:unknown){
 const u=String(url||"").trim();
 if(!LINK_RE.test(u)){toast(t("drop.bad"));return}
 if(!TAURI){toast(t("dc.desktop"));return}
 toast(t("drop.busy"),2600);
 try{
  const r=await inv<DcLink>("link_resolve",{url:u}) as DcLink;
  const list=(r?.tracks||[]).filter(x=>x&&x.id) as [MwTrack,...MwTrack[]];
  if(!list.length)throw new Error(t("hs.empty"));
  const key="x:link:"+(r.service||"")+":"+String(list[0].id)+":"+list.length;
  xlistSet(key,r.title||list[0].t||"Link",list);
  await setTrack(list[0],true,false,key);
  toast(list.length>1?fill("drop.list",{n:r.title||list[0].al||"",c:list.length}):fill("drop.one",{n:`${list[0].a||""} — ${list[0].t||""}`}));
 }catch(e){toast(t("drop.bad")+": "+errText(e),5200)}}
const AUDIO_EXT=/\.(mp3|flac|wav|ogg|oga|m4a|aac|opus)$/i,IMG_EXT=/\.(png|jpe?g|gif|webp|avif|bmp)$/i,VID_EXT=/\.(mp4|webm|mov|m4v)$/i;
async function dropFiles(files:File[]){
 const audio=files.filter(f=>/^audio\//.test(f.type)||AUDIO_EXT.test(f.name));
 if(audio.length){
  const added=audio.map(f=>{
   const base=f.name.replace(/\.[^/.]+$/,"");
   const p=base.includes(" - ")?base.split(" - "):null;
   return {id:"loc_blob_"+Date.now()+"_"+Math.random().toString(36).slice(2,7),t:(p?p.slice(1).join(" - "):base).trim()||"Unknown",
    a:(p?p[0]!:"—").trim()||"—",al:"Local Files",s:"local",mode:"local",url:URL.createObjectURL(f),blob:f}});
  mergeLocal(added);
  setTrack(added[0]!,true,false,"loc");
  return}
 const pic=files.find(f=>/^(image|video)\//.test(f.type)||IMG_EXT.test(f.name)||VID_EXT.test(f.name));
 const W=window.MWFX?.wall;
 if(pic&&W){
  if(await W.setFile(pic)){W.settings.wallApp=true;W.save();W.render();wallUI();toast(t("wall.set"))}
  return}
 toast(t("drop.bad"))}
function dndInit(){
 const zone=$("dropzone") as (HTMLElement&{_t?:number})|null;if(!zone)return;
 let depth=0,internal=false,hideT=0;
 const kinds=(e:DragEvent)=>[...(e.dataTransfer?.types||[])];
 const field=(e:Event)=>e.target instanceof Element&&!!e.target.closest("input,textarea,[contenteditable]");
 const wanted=(e:DragEvent)=>!internal&&!field(e)&&kinds(e).some(k=>k==="Files"||k==="text/uri-list"||k==="text/plain");
 const show=()=>{clearTimeout(hideT);if(zone.hidden){zone.hidden=false;requestAnimationFrame(()=>{zone.dataset.on="true"})}};
 const hide=()=>{clearTimeout(hideT);depth=0;zone.dataset.on="false";hideT=setTimeout(()=>{zone.hidden=true},180)};
 document.addEventListener("dragstart",()=>{internal=true},true);
 document.addEventListener("dragend",()=>{internal=false;hide()},true);
 addEventListener("dragenter",e=>{if(!wanted(e))return;e.preventDefault();depth++;show()});
 addEventListener("dragover",e=>{
  if(!wanted(e))return;e.preventDefault();
  if(e.dataTransfer)e.dataTransfer.dropEffect="copy";
  show();clearTimeout(zone._t);zone._t=setTimeout(hide,600)});
 addEventListener("dragleave",e=>{if(!wanted(e))return;depth=Math.max(0,depth-1);if(!depth)hide()});
 addEventListener("drop",e=>{
  if(internal){internal=false;return}
  if(!kinds(e).length||field(e))return;
  e.preventDefault();hide();
  const dt=e.dataTransfer;if(!dt)return;
  const files=[...(dt.files||[])];
  if(files.length){dropFiles(files);return}
  const txt=dt.getData("text/uri-list")||dt.getData("text/plain")||"";
  const url=txt.split(/\r?\n/).map(s=>s.trim()).find(s=>s&&!s.startsWith("#")&&LINK_RE.test(s))||"";
  if(url)openLink(url);else toast(t("drop.bad"))});
 /* Ctrl+V of a music link anywhere outside a text field plays it. */
 document.addEventListener("paste",e=>{
  const tg=e.target;
  if(tg instanceof Element&&tg.closest("input,textarea,select,[contenteditable],[contenteditable=true]"))return;
  const s=(e.clipboardData?.getData("text")||"").trim();
  if(!s||!LINK_RE.test(s)||!(MUSIC_HOST.test(s)||/^spotify:/i.test(s)))return;
  e.preventDefault();openLink(s)})}

/* ═══════════════════ wallpaper + cover settings ═══════════════════ */
function wallUI(){
 const W=window.MWFX?.wall;if(!W)return;
 const st=W.settings;
 const sw=$("wall-app");if(sw){sw.setAttribute("aria-pressed",String(!!st.wallApp));sw.classList.toggle("on",!!st.wallApp)}
 const box=$("wall-app-box");if(box)box.dataset.on=String(!!st.wallApp);
 const nm=$("wall-app-name");if(nm){nm.textContent=W.has()?(W.name()||t("wall.set")):t("wall.none");nm.title=nm.textContent}
 const clr=$("wall-app-clear") as HTMLButtonElement|null;if(clr)clr.disabled=!W.has();
 const rng=(id:string,v:number,suf:string)=>{const r=$(id) as HTMLInputElement|null;if(r){if(+r.value!==+v)r.value=v as unknown as string;paintRange(r)}const o=$(id+"-v");if(o)o.textContent=v+suf};
 rng("wall-app-dim",st.wallAppDim??55,"%");
 rng("wall-app-blur",st.wallAppBlur??0,"px");
 const cf=$("cov-follow");if(cf){const on=st.coverFollow!==false;cf.setAttribute("aria-pressed",String(on));cf.classList.toggle("on",on)}}
function wallInit(){
 const W=window.MWFX?.wall;if(!W)return;
 const st=W.settings;
 const on=(id:string,ev:string,fn:(e:Event)=>unknown)=>$(id)?.addEventListener(ev,fn);
 on("wall-app","click",async()=>{
  if(!st.wallApp&&!W.has()){const ok=await W.pick();if(!ok){wallUI();return}}
  st.wallApp=!st.wallApp;W.save();W.render();wallUI()});
 on("wall-app-pick","click",async()=>{if(await W.pick()){st.wallApp=true;W.save();W.render()}wallUI()});
 on("wall-app-url","click",async()=>{
  const inp=$("modal-input") as HTMLInputElement|null,ml=inp?inp.maxLength:60;
  if(inp)inp.maxLength=2048;
  let u:string|null=null;
  try{u=await askText(t("dlg.wall.t"),W.isLink()?st.wallLink:"",{icon:"wallpaper",label:t("dlg.link"),placeholder:"https://…",sub:t("wall.url.ask"),required:true,max:2048})}finally{if(inp)inp.maxLength=ml>0?ml:60}
  if(u==null||!String(u).trim())return;
  if(!(await W.setUrl(u))){toast(t("wall.url.bad"));return}
  st.wallApp=true;W.save();W.render();wallUI();toast(t("wall.set"))});
 on("wall-app-clear","click",async()=>{
  await W.clear();st.wallApp=false;W.save();W.render();
  if(S.fpBgMode==="wallpaper"){S.fpBgMode="dynamic";try{applyFPSettings()}catch(_){}save()}
  wallUI()});
 on("wall-app-dim","input",e=>{st.wallAppDim=+(e.target as HTMLInputElement).value;W.save();W.render();wallUI()});
 on("wall-app-blur","input",e=>{st.wallAppBlur=+(e.target as HTMLInputElement).value;W.save();W.render();wallUI()});
 on("cov-follow","click",()=>{window.MWFX?.cover?.follow?.(!(st.coverFollow!==false));wallUI()});
 addEventListener("mw:wall",wallUI);
 wallUI()}

/* ═══════════════════════ events + boot ═══════════════════════ */
document.addEventListener("click",e=>{
 const tg=e.target;if(!(tg instanceof Element))return;
 const character=tg.closest<HTMLElement>("[data-focus-character]");
 if(character){ownWave.setSettings({discovery:Number(character.dataset.focusCharacter)});return}
 if(tg.closest("[data-wave-dislike]")){const tr=queue.find(x=>x&&x.mode!=="empty");if(tr)toggleDislike(tr);return}
 const card=tg.closest<HTMLElement>("[data-card]");if(card){e.preventDefault();onCard(card.dataset.card!);return}
 const sp=tg.closest<HTMLElement>("[data-shplay]");if(sp){playShelf(sp.dataset.shplay!);return}
 const sc=tg.closest<HTMLElement>("[data-hsscroll]");
 if(sc){
  const rowEl=sc.closest(".hs-shelf")?.querySelector(".hs-row");
  if(rowEl)rowEl.scrollBy({left:(+sc.dataset.hsscroll!||1)*rowEl.clientWidth*.85,behavior:RM?"auto":"smooth"});
  return}
 const tab=tg.closest<HTMLElement>("[data-hstab]");if(tab){hsTab(tab.dataset.hstab);return}
 if(tg.closest("[data-hsretry]")){hsLoad(HS.svc,true);return}
 if(tg.closest("[data-personal-all]")){void personalPlay(0);return}
 const personal=tg.closest<HTMLElement>("[data-personal-play]");if(personal){void personalPlay(Number(personal.dataset.personalPlay));return}
 if(tg.closest("[data-dcback]")){dcBack();return}
 if(tg.closest("[data-dcplay]")){dcPlay(false);return}
 if(tg.closest("[data-dcshuffle]")){dcPlay(true);return}
 if(tg.closest("[data-dcsave]")){dcSave();return}
 if(tg.closest("[data-dcretry]")){dcRetry();return}
 if(tg.closest("[data-dcradio]")){const st=dcTop();if(st&&st.type==="artist")artistRadio(st);return}
 const fol=tg.closest("[data-dcfollow]");if(fol){dcFollow(fol);return}
 const bio=tg.closest("[data-dcbio]");
 if(bio){const p=bio.parentElement?.querySelector<HTMLElement>(".dc-bio");if(p){const open=p.dataset.clamp==="1";p.dataset.clamp=open?"0":"1";bio.setAttribute("aria-expanded",String(open));bio.textContent=open?waveWord("Свернуть","Show less"):t("dv.more")}return}
 const ap=tg.closest<HTMLElement>("[data-artpage]");if(ap?.dataset.artpage){if(ap.dataset.artistOrigin==="library"){if(!openLibraryArtist(ap.dataset.artpage))toast(waveWord("Артиста больше нет в медиатеке.","This artist is no longer in your library."))}else openArtistPage(ap.dataset.artpage);return}
 if(tg.closest("#wv-tune")){tuneSet(!TUNE.open);return}
 if(tg.closest("#hero-skip")){next(true);return}});
document.addEventListener("keydown",e=>{
 if(e.key!=="Escape"||e.defaultPrevented)return;
 if(TUNE.open){tuneSet(false);return}
 if(HS.open&&S.view==="home"&&$("hsheet")?.contains(document.activeElement)&&fp.dataset.open!=="true"&&!(typeof settingsIsOpen==="function"&&settingsIsOpen()))hsSet(false)});

/* Services connect late (the keychain answers after boot) and the language
   can change: the sheet tabs, the wave caption and an open page follow. */
function refreshAll(){
 hsHint();hsTabs();paintCollections();paintWaveUI();
 if(HS.open&&S.view==="home"){const b=$("hs-body");if(b&&b.dataset.svc!==HS.svc)hsLoad(HS.svc)}}
const legacyRenderSrv=window.renderSrv;
if(typeof legacyRenderSrv==="function")window.renderSrv=function(this:unknown){const r=legacyRenderSrv.apply(this,arguments as unknown as []);try{refreshAll()}catch(_){}return r};
const legacyI18n=window.applyI18n;
if(typeof legacyI18n==="function")window.applyI18n=function(this:unknown){
 const r=legacyI18n.apply(this,arguments as unknown as []);
 try{
  wallUI();
  const wall=window.MWFX?.wall, name=$("fp-wall-name");
  if(wall&&name)name.textContent=wall.has()?(wall.name()||t("wall.set")):t("wall.none");
  const hero=$("hero");if(hero)hero.dataset.key="";
  HS.cache.clear();const b=$("hs-body");if(b)b.dataset.svc="";
  refreshAll();
  if(S.view==="discover")dcRender();
 }catch(_){}
 return r};

/* An account signed in or out: its tab of the sheet is read again. */
window.hsForget=id=>{
 if(id)HS.cache.delete(id);else HS.cache.clear();
 const b=$("hs-body");if(b&&(!id||b.dataset.svc===id))b.dataset.svc="";
 try{refreshAll()}catch(_){}};
function init(){
 waveCfg();paintWaveUI();hsTabs();hsInit();wallInit();dndInit();
 window.renderWaveHint=waveHint;window.paintHero=paintHero;
 /* While the wave plays, the hero's main button pauses it rather than
    building a new one from scratch. */
 const st=$("start");if(st)st.onclick=()=>{
  if(!ownWave.modeAvailable()){tuneSet(true);return}
  if(ownWave.isExhausted()){void ownWave.start();return}
  if(waveLive()){toggle();return}
  void ownWave.start()
 };
 /* Ready before the user pulls the sheet up. */
 setTimeout(refreshAll,1600);
 setTimeout(()=>{refreshAll();if(TAURI&&HS.svc&&!HS.cache.has(HS.svc))hsShelves(HS.svc).catch(()=>{})},4200)}

/* Keep the pre-existing source-specific implementation isolated for a
 future explicitly authorized adapter review. No such connector is currently
 registered; these legacy helpers are intentionally NOT callable from the
 Meowave/Service mode switch, and must not silently fall back. */
void [wave2Start,wave2Extend,waveNoteStart,WV_ROWS,optSub,waveTags,waveLine,setWaveOpt,waveReset];
Object.assign(window,{tuneSet,
 wave2Start:()=>ownWave.start(),wave2Extend:()=>ownWave.extend(),
 waveNoteStart:(tr:MwTrack|null|undefined)=>ownWave.noteSelection(tr),
 waveNoteEnd:(tr:MwTrack|null|undefined,finished:boolean)=>ownWave.noteEnd(tr,finished),
 openArtistPage,openCollection,openLink,
 MWDISC:{WV,HS,DC,waveCfg,waveSource,hsLoad,hsSet,paintCollections,dcRender,shelvesHTML,mixBatch,waveFilter}});
init();
}
