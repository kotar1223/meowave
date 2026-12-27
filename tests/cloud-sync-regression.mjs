import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const app=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function section(start,end){
 const a=app.indexOf(start), b=app.indexOf(end,a+start.length);
 assert.ok(a>=0&&b>a,`Section markers: ${start}, ${end}`);
 return app.slice(a,b);
}
function setup(){
 const backing=new Map();
 const ctx=vm.createContext({
  console:{warn(){}}, Date, Map, Set, URL,
  document:{getElementById(){return null}}, window:{},
  setTimeout(fn,ms){if(ms===0)queueMicrotask(fn);return 1},clearTimeout(){},
  localStorage:{getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v),removeItem:k=>backing.delete(k)},
  S:{view:'library',sp:{on:false},eqByPl:{},dislikes:{}},sb:null,sbUser:null,sbProfile:null,sbStats:null,
  messages:[],TRACKS:[],LANG:'en',ANDROID:false,TAURI:false,
  t:k=>k,toast(msg){ctx.messages.push(msg)},save(){},saveNow(){},
  renderLib(){},renderWaveHint(){},renderProfile(){},syncAchievements(){},autoDownload(){},dcPush(){},
  askConfirm:async()=>true,askText:async()=>'renamed',
 });
 const insert=(p,q)=>vm.runInContext(section(p,q),ctx);
 insert('let prefsTimer=0,','/* A track is identified');
 insert('const REPORT={','setInterval(()=>flushListening(false)');
 insert('const FAVQ={','/* Per-track equaliser');
 insert('async function deletePlaylist(pid){','/* Downloads go through');
 insert('const SP_IMPORT_MAX=','function initUIFont()');
 return {ctx,run:code=>vm.runInContext(code,ctx)};
}
const arr=a=>Array.from(a);
test('501 favorites batch at 500 and last click wins after a failure',async()=>{
 const {ctx,run}=setup();
 let reject;
 const payloads=[];
 ctx.sbUser={id:'u'};
 ctx.sb={rpc(_,arg){payloads.push(arg);if(payloads.length===1)return new Promise(r=>reject=r);return Promise.resolve({})}};
 run(`for(let i=0;i<501;i++)queueFav({s:'ytm',id:String(i),t:'Title'},true);`);
 const previous=run('flushFavorites()');
 run(`queueFav({s:'ytm',id:'0'},false)`);
 reject({error:Error('offline')});
 assert.equal(await previous,false);
 assert.equal(await run('flushFavorites()'),true);
 assert.deepEqual(payloads.map(p=>[p.adds.length,p.removes.length]),[[500,0],[500,1]]);
 assert.equal(payloads[1].adds.some(x=>x.source_track_id==='0'),false);
});
test('favorite pagination and in-flight deletion are preserved',async()=>{
 const {ctx,run}=setup();
 let firstPage;
 const seen=[];
 const records=Array.from({length:501},(_,i)=>({source:'ytm',source_track_id:String(i),title:'Title'}));
 ctx.sbUser={id:'u'};
 ctx.sb={from(){return this},select(){return this},eq(){return this},order(){return this},
  range(a,b){seen.push([a,b]);if(a===0)return new Promise(r=>firstPage=r);return Promise.resolve({data:records.slice(a,b+1)})},
  rpc(){return Promise.resolve({})}};
 const result=run('pullFavorites()');
 run(`queueFav({s:'ytm',id:'0'},false)`);
 firstPage({data:records.slice(0,500)});
 assert.equal(await result,true);
 assert.deepEqual(seen,[[0,499],[500,999]]);
 assert.equal(ctx.TRACKS.length,500);
 assert.equal(ctx.TRACKS.some(t=>t.id==='0'),false);
});
test('preferences serialize server writes and keep newer inputs',async()=>{
 const {ctx,run}=setup();
 let resolve;
 const accents=[];
 ctx.S.accent='a';
 ctx.sbUser={id:'u'};ctx.sbProfile={prefs:{}};
 ctx.sb={rpc(_,arg){accents.push(arg.p.accent);return accents.length===1?new Promise(r=>resolve=r):Promise.resolve({})}};
 const first=run('pushPrefs();flushPrefs()');
 ctx.S.accent='b';
 await run('pushPrefs();flushPrefs()');
 assert.deepEqual(accents,['a']);
 resolve({});await first;await run('flushPrefs()');
 assert.deepEqual(accents,['a','b']);
 assert.equal(ctx.sbProfile.prefs.accent,'b');
});
test('listening preserves concurrent counts and chunks field limits',async()=>{
 const {ctx,run}=setup();
 const payloads=[];
 let release;
 ctx.sbUser={id:'u'};
 ctx.sb={rpc(_,arg){payloads.push(arg);return payloads.length===1?new Promise(r=>release=r):Promise.resolve({})}};
 run(`REPORT.tracks=201;REPORT.secs=60;`);
 const job=run('flushListening(true)');
 run(`noteTrackStart({s:'sc',id:'later',t:'Later'});noteListening(5);`);
 release({});await job;
 assert.deepEqual(payloads.map(p=>p.new_tracks),[200,1]);
 assert.equal(run('REPORT.tracks'),1);
 assert.equal(run('REPORT.secs'),5);
});
test('v19 import uses exact cap, keeps source and local path through serialization',async()=>{
 const {ctx,run}=setup();
 const calls=[];
 ctx.sbUser={id:'u'};ctx.sb={rpc(name,args){calls.push([name,args]);return Promise.resolve({data:'server'});}};
 assert.equal(await run(`importRows(Array.from({length:2001},(_,i)=>({id:String(i),s:'ytm',t:'Song'})),'ytm','Mixed',false,'ytm:PLabCDE123456')`),true);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'save_local_playlist');
 assert.equal(calls[0][1].tracks.length,2000);
 assert.equal(calls[0][1].import_key,'ytm:PLabCDE123456');
 assert.match(calls[0][1].client_key,/^loc-/);
 assert.equal(run(`JSON.parse(JSON.stringify(plSerialize(PLAYLISTS[0]))).src`),'ytm:PLabCDE123456');
 assert.equal(run(`plSerialize({tracks:[{s:'local',id:'1',path:'/music/song.wav',mediaRef:'a'}]}).tracks[0].path`),'/music/song.wav');
 assert.equal(run(`importSourceKey('sp','https://open.spotify.com/intl-ru/playlist/ABcdEf42Zq?si=PQRS')`),'sp:ABcdEf42Zq');
});
test('legacy sync retries use the same draft id and failure keeps local tracks',async()=>{
 const {ctx,run}=setup();
 const calls=[];
 ctx.sbUser={id:'u'};
 ctx.sb={rpc(name,args){
  calls.push([name,args]);
  if(name==='save_local_playlist')return Promise.resolve({error:{code:'PGRST202'}});
  if(name==='create_playlist')return Promise.resolve({data:'legacy'});
  if(calls.filter(([n])=>n==='playlist_sync').length===1)return Promise.resolve({error:Error('offline')});
  return Promise.resolve({});
 }};
 assert.equal(await run(`importRows([{s:'sc',id:'1',t:'Song'}],'sc','One',false,'sc:owner:set')`),false);
 assert.equal(run('PLAYLISTS[0].cloudDraft'),'legacy');
 assert.equal(run('PLAYLISTS[0].tracks.length'),1);
 assert.equal(await run('plAdopt(PLAYLISTS[0])'),true);
 assert.equal(run('PLAYLISTS[0].id'),'legacy');
 assert.equal(calls.filter(([name])=>name==='create_playlist').length,1);
});
test('failed cloud deletion never reports success or drops the playlist',async()=>{
 const {ctx,run}=setup();
 ctx.sbUser={id:'u'};
 ctx.sb={from(){return this},delete(){return this},eq(){return this},select(){return Promise.resolve({error:Error('offline')})}};
 await run(`PLAYLISTS=[{id:'cloud',name:'test',tracks:[]}];deletePlaylist('cloud')`);
 assert.equal(run('PLAYLISTS.length'),1);
 assert.ok(ctx.messages.some(m=>m.includes('offline')));
 assert.ok(!ctx.messages.includes('pl.deleted'));
});
test('late import replies do not re-enable import after the field is cleared',async()=>{
 const {ctx,run}=setup();
 let callback;
 const el={
  'import-modal':{dataset:{open:'true'}},
  'import-url':{value:'https://music.youtube.com/playlist?list=PLabCDE123456'},
  'import-detected':{hidden:true},'import-run-btn':{disabled:true},
 };
 ctx.document={getElementById:id=>el[id],querySelector(){return null},querySelectorAll(){return []}};
 ctx.inv=()=>new Promise(r=>callback=r);
 const result=run('fetchImportTracks()');
 el['import-url'].value='';
 run('invalidateImport()');
 callback([{id:'1',s:'ytm'}]);await result;
 assert.equal(el['import-detected'].hidden,true);
 assert.equal(el['import-run-btn'].disabled,true);
 assert.equal(run('importedStagingTracks.length'),0);
});
test('v19 reimport appends through the atomic RPC and preserves manual tracks',async()=>{
 const {ctx,run}=setup();
 const request=[];
 ctx.sbUser={id:'u'};ctx.sb={
  rpc(name,args){request.push([name,args]);return Promise.resolve({data:'server'})},
  from(){return this},select(){return this},eq(){return this},order(){return this},
  range(){return Promise.resolve({data:[
   {source:'sc',source_track_id:'manual',title:'Manual'},
   {source:'sc',source_track_id:'new',title:'New'}
  ]})}
 };
 await run(`PLAYLISTS=[{id:'server',cloudOwner:'u',name:'test',src:'sc:owner:set',import_key:'sc:owner:set',tracks:[{s:'sc',id:'manual'}]}];importRows([{s:'sc',id:'new',t:'New'}],'sc','test',false,'sc:owner:set')`);
 assert.equal(request[0][0],'save_local_playlist');
 assert.deepEqual(arr(request[0][1].tracks).map(t=>t.source_track_id),['new']);
 assert.deepEqual(arr(run('PLAYLISTS[0].tracks.map(t=>t.id)')),['manual','new']);
});

const waitReply=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const favRecord=id=>({source:'ytm',source_track_id:id,title:'Synthetic '+id,added_at:'2026-01-01T00:00:00Z'});
function favoriteClient(page,rpc=()=>({})){
 return {from(){let uid;const q={select(){return q},eq(k,v){if(k==='user_id')uid=v;return q},order(){return q},range(a,b){return Promise.resolve(page(uid,a,b))}};return q},rpc(name,args){return Promise.resolve(rpc(name,args))}};
}
test('new account favorite pull proceeds while an older account read is pending',async()=>{
 const {ctx,run}=setup(),old=waitReply();
 ctx.sbUser={id:'A'};ctx.sb=favoriteClient(uid=>uid==='A'?old.promise:{data:[favRecord('B-favorite')]});
 const first=run('pullFavorites()');ctx.sbUser={id:'B'};
 try{
  assert.equal(await run('pullFavorites()'),true);
  assert.ok(ctx.TRACKS.some(t=>t.id==='B-favorite'&&t.fav));
 }finally{old.resolve({data:[favRecord('A-favorite')]});await first}
 assert.equal(ctx.TRACKS.some(t=>t.id==='A-favorite'),false);
});
test('new account favorite flush is not held behind delayed old-account write',async()=>{
 const {ctx,run}=setup(),old=waitReply(),writes=[];
 ctx.sbUser={id:'A'};ctx.sb=favoriteClient(()=>({data:[]}),(name,args)=>{writes.push({uid:ctx.sbUser.id,args});return writes.length===1?old.promise:{}});
 run(`queueFav({s:'ytm',id:'A-track'},true)`);const first=run('flushFavorites()');
 ctx.sbUser={id:'B'};run(`queueFav({s:'sc',id:'B-track'},false)`);const second=run('flushFavorites()');
 try{await Promise.resolve();assert.equal(writes.length,2);assert.equal(writes[1].uid,'B');assert.equal(writes[1].args.removes[0][1],'B-track')}
 finally{old.resolve({});await first;await second}
 assert.equal(run('FAVQ.removes.size'),0);
});
test('persisted removal corrects local stale heart even when server row is already absent',async()=>{
 const {ctx,run}=setup(),writes=[];
 ctx.sbUser={id:'u'};ctx.TRACKS=[{id:'old',s:'ytm',t:'Synthetic',fav:true}];
 ctx.localStorage.setItem('mw.fav.removes.u',JSON.stringify([['ytm','old']]));
 ctx.sb=favoriteClient(()=>({data:[]}),(name,args)=>{writes.push(args);return {}});
 assert.equal(await run('pullFavorites()'),true);assert.equal(ctx.TRACKS[0].fav,false);
 await run('pullFavorites()');assert.equal(writes.some(p=>p.adds.some(x=>x.source_track_id==='old')),false);
});
test('remote heart on already-known track is saved and repainted',async()=>{
 const {ctx,run}=setup();let saves=0,renders=0;
 ctx.sbUser={id:'u'};ctx.TRACKS=[{id:'known',s:'ytm',t:'Synthetic',fav:false}];
 ctx.save=()=>saves++;ctx.renderLib=()=>renders++;
 ctx.sb=favoriteClient(()=>({data:[favRecord('known')]}));
 await run('pullFavorites()');assert.equal(ctx.TRACKS[0].fav,true);assert.ok(saves>0&&renders>0);
});
const plTrack=(id)=>({s:'sc',id,t:'Synthetic '+id,mode:'local'});
const plRecord=(id)=>({source:'sc',source_track_id:id,title:'Synthetic '+id,position:0});
const serverPl=(id,tracks=['old'])=>({id,name:'Synthetic list',playlist_tracks:tracks.map(plRecord)});
function playlistClient(read,rpc=()=>({})){
 return {from(table){let action='read',uid;const q={select(){return q},eq(k,v){if(k==='owner_id')uid=v;return q},delete(){action='delete';return q},order(){return q},then(yes,no){return Promise.resolve(action==='delete'?{data:[{id:'p'}]}:read(uid,table)).then(yes,no)}};return q},rpc(name,args){return Promise.resolve(rpc(name,args))}};
}
test('old playlist snapshot cannot overwrite a completed same-account track addition',async()=>{
 const {ctx,run}=setup(),old=waitReply();ctx.sbUser={id:'u'};ctx.sb=playlistClient(()=>old.promise);
 run(`PLAYLISTS=[{id:'p',cloudOwner:'u',name:'List',tracks:[{s:'sc',id:'old'}]}]`);
 const pulling=run('loadPlaylists()');await run(`addToPlaylist('p',{s:'sc',id:'new',mode:'local'})`);
 old.resolve({data:[serverPl('p')]});await pulling;
 assert.deepEqual(arr(run("PLAYLISTS[0].tracks.map(x=>x.id)")),['old','new']);
});
test('old playlist snapshot cannot resurrect a just-deleted playlist',async()=>{
 const {ctx,run}=setup(),old=waitReply();ctx.sbUser={id:'u'};ctx.sb=playlistClient(()=>old.promise);
 run(`PLAYLISTS=[{id:'p',cloudOwner:'u',name:'List',tracks:[{s:'sc',id:'old'}]}]`);
 const pulling=run('loadPlaylists()');await run(`deletePlaylist('p')`);
 old.resolve({data:[serverPl('p')]});await pulling;
 assert.equal(run("PLAYLISTS.some(p=>p.id==='p')"),false);
});
test('a playlist created/adopted while older empty snapshot waits is retained',async()=>{
 const {ctx,run}=setup(),old=waitReply();ctx.sbUser={id:'u'};ctx.sb=playlistClient(()=>old.promise,(name)=>name==='save_local_playlist'?{data:'fresh-server-id'}:{});
 const pulling=run('loadPlaylists()');assert.equal(await run(`newPlaylist('My list')`),'fresh-server-id');
 old.resolve({data:[]});await pulling;assert.equal(run("PLAYLISTS.some(p=>p.id==='fresh-server-id')"),true);
});
test('playlist mutation already in flight survives a concurrent snapshot',async()=>{
 const {ctx,run}=setup(),write=waitReply();ctx.sbUser={id:'u'};ctx.sb=playlistClient(()=>({data:[serverPl('p')]}),()=>write.promise);
 run(`PLAYLISTS=[{id:'p',cloudOwner:'u',name:'List',tracks:[{s:'sc',id:'old'}]}]`);
 const adding=run(`addToPlaylist('p',{s:'sc',id:'new',mode:'local'})`);await run('loadPlaylists()');
 write.resolve({});await adding;assert.deepEqual(arr(run("PLAYLISTS[0].tracks.map(x=>x.id)")),['old','new']);
});
test('old account playlist read stays obsolete after account round trip',async()=>{
 const {ctx,run}=setup(),old=waitReply();let aReads=0;ctx.sbUser={id:'A'};
 ctx.sb=playlistClient(uid=>uid==='A'?(++aReads===1?old.promise:{data:[serverPl('A-current')]}):{data:[serverPl('B-current')]});
 const first=run('loadPlaylists()');ctx.sbUser={id:'B'};await run('loadPlaylists()');
 ctx.sbUser={id:'A'};await run('loadPlaylists()');old.resolve({data:[serverPl('A-obsolete')]});await first;
 assert.deepEqual(arr(run('PLAYLISTS.map(p=>p.id)')),['A-current']);
});


test('adoption immediately remaps visible tile, row context and keyboard focus to server id',async()=>{
 const {ctx,run}=setup();ctx.sbUser={id:'u'};ctx.sb=playlistClient(()=>({data:[]}),(name)=>name==='save_local_playlist'?{data:'server-tile'}:{});
 ctx.S.tab='pl';ctx.PLAYCTX={key:'pl:loc-fixture'};ctx.PLCTX={pid:'loc-fixture'};
 const tile={dataset:{plid:'loc-fixture'},focus(){this.focused=true}},action={dataset:{rmpl:'loc-fixture',listctx:'pl:loc-fixture'}};
 ctx.document={activeElement:tile,querySelectorAll:s=>s==='[data-plid]'?[tile]:[tile,action]};
 let renders=0;ctx.renderLib=()=>{renders++;assert.equal(tile.dataset.plid,'server-tile')};
 run(`PLAYLISTS=[{id:'loc-fixture',name:'List',tracks:[]}]`);
 assert.equal(await run('plAdopt(PLAYLISTS[0])'),true);
 assert.equal(tile.dataset.plid,'server-tile');assert.equal(action.dataset.rmpl,'server-tile');assert.equal(action.dataset.listctx,'pl:server-tile');
 assert.equal(ctx.PLAYCTX.key,'pl:server-tile');assert.equal(ctx.PLCTX.pid,'server-tile');assert.ok(tile.focused&&renders>0);
});
