/* Exercise the actual legacy player functions in a small sandbox of mocked
   local tracks, provider availability and transports. No media or network. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const between=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const functions=between('function next(userInitiated)','/* Resolving a stream')+
  between('function prefetchNextSoon(pos)','function stopAtEnd()')+
  between('function prev(){','/* Play/pause icon swap');
const track=(id,s='local',cached=false)=>({id,s,mode:'local',d:90,cached});
function fixture(current,{online=false,repeat=false,stack=[],history=[],pool=[],queue=[],disabled=[]}={}){
  const selected=[],prefetch=[],stops=[];
  const ctx=vm.createContext({
    S:{current,pos:0,playing:true,repeat,shuffle:false,dur:90}, A:{audio:{}},
    PLAYCTX:{key:'loc'}, RMX:false, SOC:{room:null}, window:{}, navigator:{onLine:online},
    TAURI:true, prefetchedFor:'', PREV_STACK:[...stack], HISTORY:history.map(tr=>({tr})),queue:[...queue],
    sameTrack:(a,b)=>a?.id===b?.id&&a?.s===b?.s,
    trackKey:x=>`${x.s}:${x.id}`,offId:x=>x.cached?'fixture-file':null,
    offOk:x=>online||x.s==='local'||x.cached,
    isDisliked:x=>!!x.disliked,playOn:s=>!disabled.includes(s),contextPool:()=>pool.filter(x=>!disabled.includes(x.s)),
    setTrack:(...args)=>{selected.push(args)}, stopAtEnd:()=>stops.push(true),
    naFor:()=>false, hqFlag:()=>false,
    inv:(...args)=>{prefetch.push(args);return Promise.resolve()},console,
  });
  vm.runInContext(functions,ctx);
  return {ctx,selected,prefetch,stops,call:s=>vm.runInContext(s,ctx)};
}

test('previous skips unavailable history while offline',()=>{
  const a=track('A'),b=track('B','ym'),c=track('C');
  const f=fixture(c,{stack:[a,b]}); f.call('prev()');
  assert.equal(f.selected.length,1); assert.equal(f.selected[0][0],a);
  assert.equal(f.selected[0][5],true,'setTrack must retain the forward queue on back navigation');
});
test('previous from history skips disabled and empty tracks, allows downloaded remote files',()=>{
  const a=track('A','ym',true),b=track('B','sc',true),empty={...track('empty'),mode:'empty'},c=track('C');
  const f=fixture(c,{history:[b,empty,a],disabled:['sc']}); f.call('prev()');
  assert.equal(f.selected.length,1); assert.equal(f.selected[0][0],a);
});
test('previous scans backward through context when previous item is unavailable',()=>{
  const a=track('A'),b=track('B','ym'),c=track('C');
  const f=fixture(c,{pool:[a,b,c]}); f.call('prev()');
  assert.equal(f.selected[0][0],a);
});
test('previous from track outside context selects the last available item',()=>{
  const a=track('A'),b=track('B'),c=track('C');
  const f=fixture(track('X'),{pool:[a,b,c]}); f.call('prev()');
  assert.equal(f.selected[0][0],c);
});
test('manual skip with repeat enabled never wraps to unavailable stream offline',()=>{
  const a=track('A'),b=track('B','ym');
  const f=fixture(a,{repeat:true,queue:[b],pool:[a,b]}); f.call('next(true)');
  assert.equal(f.selected.length,0);
});
test('manual repeat-wrap can select a confirmed cached track when offline',()=>{
  const a=track('A'),b=track('B','ym'),c=track('C','ym',true);
  const f=fixture(a,{repeat:true,pool:[a,b,c]}); f.call('next(true)');
  assert.equal(f.selected[0][0],c);
});
test('repeat-off list ends after skipping unavailable queue item',()=>{
  const a=track('A'),b=track('B','ym');
  const f=fixture(a,{queue:[b],pool:[a,b]}); f.call('next(false)');
  assert.equal(f.selected.length,0); assert.equal(f.stops.length,1);
});
test('prefetch never requests a network stream while offline',()=>{
  const f=fixture(track('A'),{queue:[track('B','ym')]}); f.call('prefetchNextSoon(81)');
  assert.equal(f.prefetch.length,0);
});
