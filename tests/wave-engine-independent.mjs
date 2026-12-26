/** Pure independent recommender regression tests. Invented metadata only.
 * node --test? Run: node wave-engine-independent.mjs /path/to/wave-engine.ts
 * No real account, provider, copyrighted audio or stream URLs are used. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
globalThis.fetch=()=>{throw Error('Recommender attempted network access')};
const w=await import(pathToFileURL(resolve(process.argv[2])));
const fixture=JSON.parse(await readFile(new URL('./recommender-fixtures.json',import.meta.url),'utf8'));
const T=fixture.tracks.map(t=>({source:t.s,id:t.id,title:t.t,artist:t.a,duration:t.d,genres:t.genre?[t.genre]:[],ready:t.playable===true}));
const key=t=>t.source+':'+t.id;
const tr=id=>T.find(x=>key(x)===id);
const sources=[
 {id:'local',access:'local',available:true,enabled:true},
 {id:'ytm',access:'authorized-playback',available:true,enabled:true,officialRadio:true},
 {id:'sc',access:'authorized-playback',available:true,enabled:true,officialRadio:false},
 {id:'ym',access:'authorized-playback',available:true,enabled:true,officialRadio:true},
 {id:'sp',access:'metadata-only',available:true,enabled:true,officialRadio:true},
 {id:'unknown',access:'unavailable',available:false,enabled:false}];
const settings=o=>w.normalizeWaveSettings({sources:['local','ytm','sc','ym','sp','unknown'],mode:'meowave',discovery:48,diversity:70,...o});
const run=(o={})=>w.planMeowave({settings:settings({}),sources,candidates:T,count:100,now:fixture.now,sessionSeed:'qa-fixed',...o});
const keys=x=>x.tracks.map(key);
const failure=[];
function check(name,fn){try{fn();console.log('PASS',name)}catch(e){failure.push({name,error:String(e)});console.error('FAIL',name,e.message)}}
check('safe default and persisted settings',()=>{
 const def=w.readWaveSettings(null);assert.deepEqual(def.sources,['local']);assert.equal(def.mode,'meowave');
 assert.equal(w.readWaveSettings('{bad').mode,'meowave');
 const s=settings({sources:['local','sc','sc'],discovery:112,diversity:-5,seeds:{genres:['ambient','ambient']}});
 assert.deepEqual(s.sources,['local','sc']);assert.equal(s.discovery,100);assert.equal(s.diversity,0);
 assert.deepEqual(w.readWaveSettings(w.serializeWaveSettings(s)),s);
 assert.deepEqual(w.resolveWaveDispatch(settings({sources:[]}),sources),{kind:'unavailable',reason:'no-sources-selected'});
});
check('modes require official authorized playback',()=>{
 assert.deepEqual(w.resolveWaveDispatch(settings({mode:'service',serviceSource:'ytm'}),sources),{kind:'service',source:'ytm'});
 for(const id of ['local','sc','sp','unknown'])assert.equal(w.resolveWaveDispatch(settings({mode:'service',serviceSource:id}),sources).kind,'unavailable',id);
 assert.equal(run({settings:settings({mode:'service',serviceSource:'ytm'})}).reason,'service-mode');
});
check('dedup cross-source, prefer playable local copy, preserve different version',()=>{
 assert.ok(w.sameRecording(tr('local:l1'),tr('ytm:y1')));
 assert.ok(w.sameRecording(tr('local:l1'),tr('sc:s1')));
 assert.ok(!w.sameRecording(tr('local:l1'),tr('local:l-live')));
 const k=keys(run());assert.ok(k.includes('local:l1'));assert.ok(k.includes('local:l-live'));
 assert.ok(!k.includes('ytm:y1')&&!k.includes('sc:s1'),k);
 const missing=T.map(t=>key(t)==='local:l1'?{...t,ready:false}:t);
 const m=keys(run({candidates:missing}));assert.ok(!m.includes('local:l1')&&m.filter(x=>['ytm:y1','sc:s1'].includes(x)).length===1,m);
});
check('session history/current excludes equivalent recordings and exhaustion',()=>{
 const k=keys(run({seen:[tr('ytm:y1')],current:tr('sc:s2')}));
 assert.ok(!k.some(x=>['local:l1','ytm:y1','sc:s1','sc:s2'].includes(x)),k);
 let last=[tr('local:l1'),tr('local:l2')];
 const out=run({candidates:last,seen:last});assert.equal(out.reason,'exhausted');assert.equal(out.tracks.length,0);
});
check('soft cross-session cooldown applies to same recording across sources',()=>{
 const cs=[tr('local:l1'),tr('local:l2')];
 let seed;
 for(let i=0;i<100;i++){if(key(run({candidates:cs,count:1,settings:settings({discovery:100,diversity:0}),sessionSeed:'r'+i}).tracks[0])==='local:l1'){seed='r'+i;break}}
 assert.ok(seed);
 const out=run({candidates:cs,count:1,recentlyPlayed:[tr('ytm:y1')],settings:settings({discovery:100,diversity:0}),sessionSeed:seed});
 assert.equal(key(out.tracks[0]),'local:l2','provider copy of recent recording did not inherit cooldown');
 const small=run({candidates:[tr('local:l1')],recentlyPlayed:[tr('ytm:y1')]});
 assert.equal(small.tracks.length,1,'cross-session cooldown should not exhaust sole eligible track');
});
check('explicit dislike carries to alternate recording without blacklisting artist',()=>{
 const orig=tr('local:l-bad'),alt=tr('ytm:y-bad');
 const fb=w.recordWaveFeedback(w.emptyWaveFeedback(),{id:'d1',kind:'dislike',at:fixture.now,track:orig});
 const related={source:'local',id:'other-same-artist',title:'Unrelated recording',artist:orig.artist,duration:200,ready:true};
 const k=keys(run({candidates:[orig,alt,related],feedback:fb}));
 assert.deepEqual(k,['local:other-same-artist'],'dislike must exclude the equivalent recording, not its unrelated artist catalog');
});
check('persisted dislike survives original copy removal and clears without extra metadata',()=>{
 const orig={...tr('local:l-bad'),url:'synthetic-url-marker',art:'synthetic-cover-marker',path:'synthetic-path-marker',token:'synthetic-credential-marker'};
 const alt=tr('ytm:y-bad');
 let fb=w.recordWaveFeedback(w.emptyWaveFeedback(),{id:'d2',kind:'dislike',at:fixture.now,track:orig});
 const encoded=w.serializeWaveFeedback(fb);
 for(const marker of ['synthetic-url-marker','synthetic-cover-marker','synthetic-path-marker','synthetic-credential-marker'])
    assert.ok(!encoded.includes(marker),'fingerprint must not retain unrelated fields');
 fb=w.readWaveFeedback(encoded);
 const absent=run({candidates:[alt],feedback:fb});assert.equal(absent.tracks.length,0);
 fb=w.recordWaveFeedback(fb,{id:'clear2',kind:'clear-dislike',at:fixture.now+100,track:orig});
 const cleared=run({candidates:[alt],feedback:fb});assert.deepEqual(keys(cleared),[key(alt)]);
});
check('ambiguous conflicting descriptors never escalate source access',()=>{
 const duplicate=[...sources,{id:'ytm',access:'metadata-only',available:true,enabled:true}];
 const out=run({sources:duplicate,candidates:[tr('ytm:y2'),tr('local:l2')]});
 assert.deepEqual(keys(out),['local:l2']);
});
check('disabled and metadata-only sources never enter queue, even ready=true',()=>{
 const cs=T.map(t=>({...t,ready:t.source==='sp'?true:t.ready}));
 const k=keys(run({settings:settings({sources:['local','sc']}),candidates:cs}));
 assert.ok(k.every(x=>x.startsWith('local:')||x.startsWith('sc:')),k);
 const all=keys(run({candidates:cs}));assert.ok(!all.includes('sp:metadata-only')&&!all.includes('local:l-missing')&&!all.includes('unknown:u1'),all);
 const offline=sources.map(s=>s.id==='local'?s:{...s,available:false});
 assert.ok(keys(run({sources:offline})).every(x=>x.startsWith('local:')));
});
check('unknown metadata remains distinct; malformed adapter candidates do not crash',()=>{
 const a=tr('local:l4'),b=tr('local:l5');assert.ok(!w.sameRecording(a,b));
 assert.deepEqual(new Set(keys(run({candidates:[a,b]}))),new Set([key(a),key(b)]));
 const out=run({candidates:[null,undefined,{source:'local',id:'',ready:true},{source:'',id:'x',ready:true},a]});
 assert.equal(out.filtered.invalid,4);assert.deepEqual(keys(out),[key(a)]);
});
check('determinism independent of input order',()=>{
 const plan=keys(run({count:8}));assert.deepEqual(keys(run({candidates:[...T].reverse(),count:8})),plan);
});
check('favorite/discovery and metadata-only preference (no metadata playback)',()=>{
 const liked={source:'local',id:'f',title:'One',artist:'Fav',duration:180,ready:true,favorite:true};
 const novel={source:'local',id:'n',title:'Two',artist:'New',duration:180,ready:true};
 assert.equal(key(run({settings:settings({discovery:0,diversity:0}),candidates:[novel,liked],count:1}).tracks[0]),'local:f');
 assert.equal(key(run({settings:settings({discovery:100,diversity:0}),candidates:[novel,liked],count:1}).tracks[0]),'local:n');
 const md={source:'sp',id:'signal',title:'One',artist:'Fav',duration:180,ready:false};
 const out=run({settings:settings({discovery:0,diversity:0}),candidates:[{...liked,favorite:false},novel,md],favoriteMetadata:[md],count:1});
 assert.equal(key(out.tracks[0]),'local:f');
});
check('strong diversity avoids adjacent artists where alternatives exist',()=>{
 const cs=[
  {id:'1',artist:'A'},{id:'2',artist:'A'},{id:'3',artist:'A'},{id:'4',artist:'B'},{id:'5',artist:'C'}].map(t=>({...t,source:'local',title:'Track '+t.id,duration:183+Number(t.id),ready:true}));
 const out=run({candidates:cs,current:{...cs[0],id:'prior',title:'Previous'},settings:settings({diversity:100,discovery:50})});
 assert.notEqual(out.tracks[0].artist,'A');
 for(let i=1;i<out.tracks.length;i++){
  const prev=out.tracks[i-1].artist;
  if(out.tracks.slice(i).some(t=>t.artist!==prev))assert.notEqual(out.tracks[i].artist,prev);
 }
 assert.equal(out.tracks.length,5);
});
check('feedback deduplicates events, does not train decode errors, skips/completions',()=>{
 const t=tr('local:l2');let state=w.emptyWaveFeedback();
 const started={id:'start',kind:'started',at:fixture.now,track:t};
 state=w.recordWaveFeedback(state,started);state=w.recordWaveFeedback(state,started);
 assert.equal(state.tracks[w.trackKey(t)].plays,1);
 const prev=state;state=w.recordWaveFeedback(state,{id:'error',kind:'error',at:fixture.now,track:t});assert.equal(state,prev);
 state=w.recordWaveFeedback(state,{id:'skip',kind:'skip',at:fixture.now+100,seconds:4,track:t});
 assert.equal(state.tracks[w.trackKey(t)].shortSkips,1);
 state=w.recordWaveFeedback(state,{id:'broken-end',kind:'finished',at:fixture.now+150,seconds:2,track:t});
 assert.equal(state.tracks[w.trackKey(t)].completions,0);
 state=w.recordWaveFeedback(state,{id:'end',kind:'finished',at:fixture.now+1000,seconds:195,track:t});
 assert.equal(state.tracks[w.trackKey(t)].completions,1);
 const restored=w.readWaveFeedback(w.serializeWaveFeedback(state));assert.deepEqual(restored.tracks,state.tracks);
});
assert.deepEqual(failure,[]);
