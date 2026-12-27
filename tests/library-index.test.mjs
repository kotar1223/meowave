/* Exact source identity and repeatable data-only benchmark using the actual
   legacy functions and 1k/5k invented local track records. No media or network.
   Run: node --test tests/library-index.test.mjs
   Benchmark: MW_LIBRARY_BENCH=1 node tests/library-index.test.mjs
   Optional MW_LIBRARY_SOURCE points the same fixture at a previous app.js. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
const src=readFileSync(process.env.MW_LIBRARY_SOURCE||new URL('../src/app.js',import.meta.url),'utf8');
const between=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i,`${a}..${b}`);return src.slice(i,j);};
const code=between('function findTrack(id,s)','const isCur=')+between('const trackIdent=','async function searchGeniusPrompt(')+between('const XLISTS=new Map();','/* Shown in the queue panel')+between('function mergeLocal(added)','function renderLocalInfo()');
const item=(id,s='local',extra={})=>({id,s,t:'Fixture '+id,a:'Synthetic artist',al:'Synthetic album',mode:'local',d:20,...extra});
function fixture({tracks=[],history=[],playlists=[],queue=[],current=null,downloads=[],paths=[]}={}){
 let offReads=0;const receipts=[];
 const ctx=vm.createContext({TRACKS:[...tracks],HISTORY:history.map(tr=>({tr})),PLAYLISTS:playlists.map(tracks=>({tracks})),queue:[...queue],S:{current,view:'library'},LOCAL_PATHS:[...paths],
  offTracks(){offReads++;return downloads},window:{MWOwnWave:{markLocalFiles(){}}},t:k=>k,toast:m=>receipts.push(m),
  renderLocalInfo(){},renderWaveHint(){},save(){},pulseLibraryActions(){},renderLib(){}});
 vm.runInContext(code,ctx);
 const run=(expr,vars={})=>{Object.assign(ctx,vars);return vm.runInContext(expr,ctx);};
 return {ctx,run,get offReads(){return offReads},receipts};
}

test('source-specific row selects exact history or playlist identity even when another service shares the id',()=>{
 const wrong=item('same','local'),right=item('same','ym'),f=fixture({tracks:[wrong],playlists:[[right]]});
 assert.equal(f.run('findTrack("same","ym")'),right);
 assert.equal(f.ctx.TRACKS.length,2);assert.equal(f.run('findTrack("same","ym")'),right);
 assert.equal(f.ctx.TRACKS.length,2);
});
test('a missing exact source must not silently match an unrelated provider id',()=>{
 const local=item('same'),f=fixture({tracks:[local]});
 assert.equal(f.run('findTrack("same","ytm")'),null);
 assert.equal(f.run('findTrack("same")'),local,'old source-less lookup is still allowed');
});
test('existing source-exact current, history, queue and downloaded records remain reachable',()=>{
 const current=item('C','sc'),history=item('H','ym'),queued=item('Q','local'),download=item('D','sp');
 const f=fixture({current,history:[history],queue:[queued],downloads:[download]});
 assert.equal(f.run('findTrack("C","sc")'),current);
 assert.equal(f.run('findTrack("H","ym")'),history);assert.equal(f.offReads,0,'history hit avoids building download list');
 assert.equal(f.run('findTrack("Q","local")'),queued);assert.equal(f.offReads,0);
 assert.equal(f.run('findTrack("D","sp")'),download);assert.equal(f.offReads,1);
});
test('bulk collection insertion preserves existing order and Spotify alias playback identity',()=>{
 const alias=item('resolved','ym',{_spOrig:{id:'origin'}}),original=item('origin','sp'),distinct=item('origin','local'),another=item('another','local');
 const f=fixture({tracks:[alias]});f.run('xlistSet("x:fixture","Fixture",incoming)',{incoming:[original,distinct,another,distinct]});
 assert.deepEqual(f.ctx.TRACKS.map(x=>[x.s,x.id]),[['ym','resolved'],['local','origin'],['local','another']]);
 assert.equal(f.run('XLISTS.get("x:fixture").tracks.length'),4);
 assert.equal(f.run('sameTrack(a,b)',{a:alias,b:original}),true);
});
test('exact-source bulk playlist adoption distinguishes aliases and provider ids',()=>{
 const alias=item('resolved','ym',{_spOrig:{id:'origin'}}),original=item('origin','sp'),local=item('origin','local');
 const f=fixture({tracks:[alias]});f.run('rememberTracks(incoming,true)',{incoming:[original,local,original]});
 assert.deepEqual(f.ctx.TRACKS.map(x=>[x.s,x.id]),[['ym','resolved'],['sp','origin'],['local','origin']]);
});
test('local folder merge keeps existing metadata/favorites and unique paths for 5000 files',()=>{
 const known=item('same','local',{path:'/fixture/existing.wav',fav:true}),other=item('same','sc');
 const f=fixture({tracks:[known,other],paths:['/fixture/existing.wav']});
 const added=[item('same','local',{path:'/fixture/existing.wav'}),...Array.from({length:5000},(_,i)=>item('local-'+i,'local',{path:'/fixture/song-'+i+'.wav'}))];
 f.run('mergeLocal(incoming)',{incoming:added});assert.equal(f.ctx.TRACKS.length,5002);assert.equal(f.ctx.LOCAL_PATHS.length,5001);assert.equal(f.ctx.TRACKS[0],known);assert.equal(known.fav,true);
 f.run('mergeLocal(incoming)');assert.equal(f.ctx.TRACKS.length,5002);assert.equal(f.ctx.LOCAL_PATHS.length,5001);
});

if(process.env.MW_LIBRARY_BENCH==='1'){
 // Same JavaScript realm for input records and the functions, like a browser;
 // avoid VM-crossing overhead in timings. Ignore UI rendering/disk time.
 const noop=()=>{};
 const build=new Function('TRACKS','LOCAL_PATHS','window','S','t','toast','renderLocalInfo','renderWaveHint','save','pulseLibraryActions','renderLib',
  code+'\nreturn {collection:items=>xlistSet("x:fixture","Fixture",items), reimport:items=>mergeLocal(items)};');
 const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const bench=(fn,items,rounds=5)=>{fn(items);const ms=[];for(let i=0;i<rounds;i++){const t=performance.now();fn(items);ms.push(performance.now()-t)}return median(ms).toFixed(2)};
 for(const n of [1000,5000]){
  const tracks=Array.from({length:n},(_,i)=>item('local-'+i,'local',{path:'/fixture/song-'+i+'.wav'}));
  const paths=tracks.map(x=>x.path);
  const f=build(tracks.slice(),paths.slice(),{},{view:'library'},x=>x,noop,noop,noop,noop,noop,noop);
  console.log(JSON.stringify({n,collection_ms:bench(f.collection,tracks),reimport_ms:bench(f.reimport,tracks)}));
 }
}
