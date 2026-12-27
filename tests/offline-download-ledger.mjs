/* Local pathname metadata only; no files, media/network or real Tauri IPC. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const code=src.slice(src.indexOf('function offSt()'),src.indexOf('/* Resolve the audio source before opening the dialog.'));
const tr=(s='ym',id='A',t='Fixture')=>({s,id,a:'Synthetic artist',t,mode:'local',d:20});
const entry=(x,p,quality=1)=>({k:x.s+':'+x.id,p,at:1,seen:Date.now(),tr:x,quality,source:x.s});
const path='/fixture/Synthetic artist - Fixture.mp3';
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject};}
function fixture({entries=[],tracks=[],invoke=()=>[],folder='/fixture',savedStore}={}){
 const store=savedStore||new Map([['mw.offline',JSON.stringify(entries)]]), logs=[];
 const ctx=vm.createContext({TAURI:true,S:{quality:'high',dlPlay:true,dlDir:folder,view:'library',tab:'loc'},navigator:{onLine:false},
   TRACKS:tracks,HISTORY:[],PLAYLISTS:[],
   trackKey:x=>x.s+':'+x.id,sameTrack:(a,b)=>a?.id===b?.id&&a?.s===b?.s,
   inv:(cmd,args)=>Promise.resolve(invoke(cmd,args)),renderLib(){},toast:m=>logs.push(m),t:x=>x,dlCopy:(ru,en)=>en,
   localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
   console:{warn(){}}
 });
 vm.runInContext(code+'\noffPaint=()=>{};',ctx);
 const run=(expr,vars={})=>{Object.assign(ctx,vars);return vm.runInContext(expr,ctx);};
 return {run,ctx,logs,store};
}

test('delayed startup registration never replaces a newly confirmed downloaded file',async()=>{
 const x=tr(),old='/fixture/old.mp3',fresh='/fixture/new.flac',pending=deferred();
 const f=fixture({entries:[entry(x,old)],invoke:(c,a)=>a.paths[0]===old?pending.promise:[{path:fresh,id:'new-id'}]});
 const initial=f.run('offBoot()');
 assert.equal(await f.run('offRemember(track,fresh,2,"ym")',{track:x,fresh}),true);
 pending.resolve([{path:old,id:'old-id'}]);await initial;
 assert.equal(f.run('offId(track)'), 'new-id');
 assert.equal(f.run("offMap().get('ym:A').p"),fresh);
});
test('forgetting while startup registration waits does not resurrect the download badge',async()=>{
 const x=tr(),pending=deferred(); const f=fixture({entries:[entry(x,path)],invoke:()=>pending.promise});
 const initial=f.run('offBoot()'); f.run('offForget(track)',{track:x});
 pending.resolve([{path,id:'old-id'}]);await initial;
 assert.equal(f.run('offLive(track)'),null);assert.equal(f.run('offId(track)'),null);
 assert.equal(f.run('offMap().size'),0);
});
test('transient startup IPC failure is retryable',async()=>{
 const x=tr();let tries=0;
 const f=fixture({entries:[entry(x,path)],invoke:()=>++tries===1?Promise.reject(Error('not ready')):[{path,id:'file'}]});
 await f.run('offBoot()');assert.equal(f.run('offId(track)',{track:x}),null);
 await f.run('offBoot()');assert.equal(tries,2);assert.equal(f.run('offId(track)'),'file');
});
test('forgetting while a newly saved file is being registered wins over stale IPC',async()=>{
 const x=tr(),pending=deferred();const f=fixture({invoke:()=>pending.promise});
 const remember=f.run('offRemember(track,p,1,"ym")',{track:x,p:path});
 f.run('offForget(track)');pending.resolve([{path,id:'local-id'}]);
 assert.equal(await remember,false);assert.equal(f.run('offId(track)'),null);
});
test('dead high-quality file does not prevent a freshly downloaded playable copy',async()=>{
 const x=tr(),old='/fixture/old.flac',fresh='/fixture/new.mp3';
 const f=fixture({entries:[entry(x,old,2)],invoke:(c,a)=>a.paths[0]===old?[{path:old,id:'old-id'}]:[{path:fresh,id:'new-id'}]});
 await f.run('offBoot()');assert.equal(f.run('offFailed(track,"http://127.0.0.1:123/stream/local/old-id")',{track:x}),true);
 assert.equal(await f.run('offRemember(track,fresh,0,"ym")',{fresh}),true);
 assert.equal(f.run('offId(track)'),'new-id');assert.equal(f.run("offMap().get('ym:A').quality"),0);
});
test('a failed local mapping does not poison an alternate remembered file',async()=>{
 const x={...tr(),_spOrig:{id:'B'}},alias=tr('sp','B'); const one='/fixture/a.mp3',two='/fixture/b.mp3';
 const f=fixture({entries:[entry(x,one),entry(alias,two)],invoke:()=>[{path:one,id:'one'},{path:two,id:'two'}]});
 await f.run('offBoot()');assert.equal(f.run('offId(track)',{track:x}),'one');
 assert.equal(f.run('offFailed(track,"http://127.0.0.1:123/stream/local/one")'),true);
 assert.equal(f.run('offId(track)'),'two');
});
test('legacy scan does not guess among separate recordings with the same filename',async()=>{
 const x=tr(),y=tr('ytm','B');const f=fixture({tracks:[x,y],invoke:()=>[{path,id:'local-id'}]});
 assert.equal(await f.run('offFind(true)'),0);assert.equal(f.run('offMap().size'),0);
});
test('legacy scan does not silently choose among multiple copies with unknown quality',async()=>{
 const x=tr();const f=fixture({tracks:[x],invoke:()=>[{path,id:'one'},{path:path.replace('.mp3',' (2).mp3'),id:'two'}]});
 assert.equal(await f.run('offFind(true)'),0);assert.equal(f.run('offMap().size'),0);
});
test('manual find restores a known downloaded file after its drive comes back',async()=>{
 const x=tr();const f=fixture({entries:[entry(x,path,2)],invoke:c=>c==='local_offline'?[]:[{path,id:'restored'}]});
 await f.run('offBoot()');assert.equal(f.run('offId(track)',{track:x}),null);
 assert.equal(await f.run('offFind(true)'),1);assert.equal(f.run('offId(track)'),'restored');
 assert.equal(f.run("offMap().get('ym:A').quality"),2);
});
test('a unique earlier download is registered once with unknown source quality',async()=>{
 const x=tr();const f=fixture({tracks:[x],invoke:()=>[{path,id:'file'}]});
 assert.equal(await f.run('offFind(true)'),1);assert.equal(f.run('offId(track)',{track:x}),'file');
 assert.equal(f.run("offMap().get('ym:A').quality"),undefined);
 assert.equal(await f.run('offFind(true)'),0);
});
test('folder switch while a scan waits discards the obsolete result',async()=>{
 const x=tr(),pending=deferred();const f=fixture({tracks:[x],invoke:()=>pending.promise});
 const scan=f.run('offFind(false)');f.run('S.dlDir="/other-fixture"');pending.resolve([{path,id:'file'}]);
 assert.equal(await scan,null);assert.equal(f.run('offMap().size'),0);
});
test('failed folder scan is distinct from a successful empty scan',async()=>{
 const f=fixture({invoke:()=>Promise.reject(Error('drive missing'))});
 assert.equal(await f.run('offFind(false)'),null);
 assert.equal(f.logs.length,0);
 assert.equal(await f.run('offFind(true)'),null);
 assert.match(f.logs[0],/Could not scan download folder/);
});


test('an exact restored path wins over a filename guess even when it appears later in the scan',async()=>{
 const x=tr();const original='/old-fixture/file.flac';
 const f=fixture({tracks:[x],entries:[entry(x,original,2)],invoke:c=>c==='local_offline'?[]:[{path,id:'guess'},{path:original,id:'verified'}]});
 await f.run('offBoot()');assert.equal(await f.run('offFind(true)'),1);
 assert.equal(f.run('offId(track)',{track:x}),'verified');assert.equal(f.run("offMap().get('ym:A').quality"),2);
});
test('a valid high-quality download continues to win over a lower-quality replacement',async()=>{
 const x=tr(),old='/fixture/high.flac',fresh='/fixture/low.mp3';
 const f=fixture({entries:[entry(x,old,2)],invoke:(c,a)=>a.paths[0]===old?[{path:old,id:'high'}]:[{path:fresh,id:'low'}]});
 await f.run('offBoot()');assert.equal(await f.run('offRemember(track,p,0,"ym")',{track:x,p:fresh}),true);
 assert.equal(f.run('offId(track)'),'high');
});


test('manual find revalidates the exact saved file after a playback failure, not automatically',async()=>{
 const x=tr();const f=fixture({entries:[entry(x,path,2)],invoke:()=>[{path,id:'same-file'}]});
 await f.run('offBoot()');assert.equal(f.run('offFailed(track,"http://127.0.0.1:123/stream/local/same-file")',{track:x}),true);
 assert.equal(f.run('offId(track)'),null);assert.equal(await f.run('offFind(false)'),0);
 assert.equal(f.run('offId(track)'),null);assert.equal(await f.run('offFind(true)'),1);
 assert.equal(f.run('offId(track)'),'same-file');assert.equal(f.run("offMap().get('ym:A').quality"),2);
});
test('explicit forget persists across restart and automatic scan, until manual find opts back in',async()=>{
 const x=tr();const first=fixture({entries:[entry(x,path)],invoke:()=>[{path,id:'local-file'}]});
 first.run('offForget(track)',{track:x});
 const restarted=fixture({savedStore:first.store,tracks:[x],invoke:()=>[{path,id:'local-file'}]});
 assert.equal(await restarted.run('offFind(false)'),0);
 assert.equal(restarted.run('offId(track)',{track:x}),null);
 assert.equal(await restarted.run('offFind(true)'),1);
 assert.equal(restarted.run('offId(track)'),'local-file');
});
