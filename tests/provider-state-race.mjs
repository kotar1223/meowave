/* Native provider state is represented only by artificial metadata replies.
   No credentials, real accounts, audio, browser sign-in, or external network. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const between=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i,`${a}..${b}`);return src.slice(i,j);};
const dropdown=between('function renderSrvDropdown(){','let tokOpen=null;');
const functions=between('const ACC_ORDER=','function accStatus(id)')+
 between('async function accLists(id,force)','async function spClientId()')+
 between('function spCheckLogin()','async function spLoginFlow()')+
 between('async function accLogout(id)','document.addEventListener("click",e=>{\n const b=e.target.closest?.("[data-accin]')+
 between('function toggleService(sid)','document.getElementById("srv")?.addEventListener')+
 between('async function saveToken(id,tok)','/* supabase: аккаунты */')+
 between('function rowsHTML(list,ctx,fn=x=>row(x),attrs=','/* Artists, derived from the library')+
 between('let tok=0,searchPageKey=', '/* The bar is built once')+
 between('async function searchRemote(query,only)','/* dev-фолбэк');
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject};};
const flush=()=>new Promise(r=>setImmediate(r));
function fixture({invoke=()=>undefined,confirm=()=>true,online=true,scope='',tracks=[]}={}){
 const calls=[],toasts=[],imports=[];
 const services=[{id:'ytm',conn:true,on:true},{id:'sc',conn:true,on:true},{id:'dz',conn:true,on:true},{id:'sp',conn:true,on:false},{id:'ym',conn:false,on:false},{id:'local',conn:true,on:true,local:true}];
 const box={innerHTML:'',classList:{add(){},remove(){}}},cnt={textContent:'',innerHTML:''};
 const defaultReply=cmd=>cmd==='list_connected_services'?['ytm','sc','dz','sp']:cmd==='spotify_login_status'?{status:'idle'}:cmd==='acc_status'?{connected:false}:null;
 const ctx=vm.createContext({TAURI:true,LANG:'en',S:{svcOn:null,view:'library',current:null},SERVICES:services,
   inv:(cmd,args)=>{calls.push([cmd,args]);const val=invoke(cmd,args);return Promise.resolve(val===undefined?defaultReply(cmd):val)},
   t:x=>x,svc:id=>services.find(s=>s.id===id)||{id,conn:false,on:false},
   renderAccounts(){},renderSrv(){},icons(){},toast:m=>toasts.push(m),
   importRows:async(...a)=>{imports.push(a)},askConfirm:async(...a)=>confirm(...a),
   save(){},pushPrefs(){},WAVE:[],queue:[],fp:{dataset:{open:'false'}},go(){},stopAtEnd(){},
   window:{hsForget(){},MWSearch:{start(){},settle:async()=>[],more(){}},
    MWRowPages:{render:(list,ctx,fn,attrs)=>'<div data-listctx="'+ctx+'"'+attrs+'>'+list.map(fn).join('')+'</div>'}},
   document:{hidden:false,getElementById:id=>id==='sres'?box:id==='scount'?cnt:null},navigator:{onLine:online},
   searchScope:()=>scope,TRACKS:[...tracks],SEARCH_HITS:[],esc:String,empty:()=>'',row:x=>String(x.t||''),
   setTimeout:(f,n)=>{if(n===260)queueMicrotask(f);return 1},clearTimeout(){},console:{warn(){},debug(){}},
 });
 ctx.MWSearch=ctx.window.MWSearch;
 vm.runInContext(functions,ctx);
 const run=(expr,vars={})=>{Object.assign(ctx,vars);return vm.runInContext(expr,ctx);};
 return {ctx,run,calls,toasts,imports,services,box};
}
const connected=(id='ytm',user='fixture')=>({service:id,connected:true,user});
const lists=names=>({items:names.map((name,i)=>({id:String(i),name}))});

test('late legacy account status cannot resurrect a just-disconnected account',async()=>{
 const old=deferred();const f=fixture({invoke:cmd=>cmd==='acc_status'?old.promise:undefined});
 f.run('accSt("ytm").st=initial',{initial:connected()});
 const request=f.run('accRefresh("ytm")');await f.run('accLogout("ytm")');
 old.resolve(connected());await request;
 assert.equal(f.run('accOn("ytm")'),false);
});
test('newer account status wins over reversed older reply',async()=>{
 const one=deferred(),two=deferred();let count=0;
 const f=fixture({invoke:cmd=>cmd==='acc_status'?(++count===1?one.promise:two.promise):undefined});
 const a=f.run('accRefresh("ytm")'),b=f.run('accRefresh("ytm")');
 two.resolve({connected:false});await b;one.resolve(connected());await a;
 assert.equal(f.run('accOn("ytm")'),false);
});
test('failed disconnect keeps the previously confirmed account and imported-list view',async()=>{
 const f=fixture({invoke:cmd=>cmd==='acc_logout'?Promise.reject(Error('bridge retry')):undefined});
 f.run('Object.assign(accSt("ytm"),{st:initial,lists:initialLists,open:true})',{initial:connected(),initialLists:lists(['My list'])});
 await f.run('accLogout("ytm")');
 assert.equal(f.run('accOn("ytm")'),true);assert.equal(f.run('accSt("ytm").open'),true);
 assert.equal(f.run('accSt("ytm").lists.items[0].name'),'My list');
});
test('retry supersedes an earlier delayed library response',async()=>{
 const one=deferred(),two=deferred();let count=0;
 const f=fixture({invoke:cmd=>cmd==='acc_lists'?(++count===1?one.promise:two.promise):undefined});
 f.run('accSt("ytm").st=initial',{initial:connected()});
 const a=f.run('accLists("ytm")'),b=f.run('accLists("ytm",true)');
 two.resolve([{id:'new',name:'New list'}]);await b;one.resolve([{id:'old',name:'Old list'}]);await a;
 assert.equal(f.run('accSt("ytm").lists.items[0].name'),'New list');
});
test('logout invalidates pending account library request',async()=>{
 const old=deferred();const f=fixture({invoke:cmd=>cmd==='acc_lists'?old.promise:undefined});
 f.run('accSt("ytm").st=initial',{initial:connected()});const request=f.run('accLists("ytm")');
 await f.run('accLogout("ytm")');old.resolve([{id:'fixture',name:'Old list'}]);await request;
 assert.equal(f.run('accSt("ytm").lists'),null);
});
test('logout while selected playlist metadata is pending does not import it after disconnect',async()=>{
 const old=deferred();const f=fixture({invoke:cmd=>cmd==='acc_tracks'?old.promise:undefined});
 f.run('Object.assign(accSt("ytm"),{st:initial,lists:initialLists,open:true})',{initial:connected(),initialLists:lists(['My list'])});
 const request=f.run('accImport("ytm",0)');await f.run('accLogout("ytm")');
 old.resolve([{id:'fixture-track'}]);await request;assert.equal(f.imports.length,0);
});
test('batch confirmation for one library cannot import a changed list by stale row index',async()=>{
 const ask=deferred();const f=fixture({confirm:()=>ask.promise,invoke:cmd=>cmd==='acc_tracks'?[{id:'fixture'}]:undefined});
 f.run('Object.assign(accSt("ytm"),{st:initial,lists:initialLists})',{initial:connected(),initialLists:lists(['Old list'])});
 const batch=f.run('accImportAll("ytm")');f.run('accSt("ytm").lists=nextLists',{nextLists:lists(['Unrelated list'])});
 ask.resolve(true);await batch;assert.equal(f.imports.length,0);
});
test('late Spotify status reply does not reconnect after explicit logout',async()=>{
 const old=deferred();const f=fixture({invoke:cmd=>cmd==='spotify_login_status'?old.promise:undefined});
 f.run('SP.me={id:"fixture",name:"Fixture"}');const pending=f.run('spCheckLogin()');
 await f.run('accLogout("sp")');old.resolve({status:'connected',account:{id:'fixture',name:'Fixture'}});await pending;
 assert.equal(f.run('SP.me'),null);
});
test('delayed account-profile refresh cannot undo logout',async()=>{
 const old=deferred();let reads=0;
 const f=fixture({invoke:cmd=>cmd==='spotify_me'?(++reads===1?old.promise:null):undefined});
 f.run('accRefreshAll()');f.run('SP.me={id:"fixture",name:"Fixture"}');await f.run('accLogout("sp")');
 old.resolve({id:'fixture',name:'Fixture'});await flush();assert.equal(f.run('SP.me'),null);
});
test('in-session provider switch remains off after refreshed connection metadata',async()=>{
 const f=fixture();f.run('toggleService("ytm")');assert.equal(f.services[0].on,false);
 await f.run('initServices()');assert.equal(f.services[0].on,false);
 assert.equal(f.run('S.svcOn.ytm'),false);
});
test('newer service availability snapshot wins over a delayed older snapshot',async()=>{
 const one=deferred(),two=deferred();let count=0;
 const f=fixture({invoke:cmd=>cmd==='list_connected_services'?(++count===1?one.promise:two.promise):undefined});
 const a=f.run('initServices()'),b=f.run('initServices()');two.resolve(['ym']);await b;one.resolve([]);await a;
 assert.equal(f.services.find(x=>x.id==='ym').conn,true);
 assert.equal(f.services.find(x=>x.id==='local').on,true);
});
test('offline search shows local match without remote track lookup or link import',async()=>{
 const local={id:'fixture-local',s:'local',mode:'local',t:'Fixture',a:'Synthetic',al:'Album'};
 const f=fixture({online:false,tracks:[local]});await f.run('search("fixture")');
 assert.equal(f.run('SEARCH_HITS.length'),1);assert.equal(f.run('SEARCH_HITS[0].id'),'fixture-local');
 assert.match(f.box.innerHTML,/data-result-count="1">Fixture<\/div>/);
 assert.equal(f.calls.filter(([cmd])=>cmd==='api_search').length,0);
 await f.run('search("https://spotify.com/playlist/fixture")');
 assert.equal(f.calls.filter(([cmd])=>cmd==='spotify_public_playlist_tracks').length,0);
 assert.equal((await f.run('searchRemote("fixture")')).length,0);
 assert.equal(f.calls.filter(([cmd])=>cmd==='api_search').length,0);
});


test('provider switch shows truthful availability, named buttons and retained keyboard focus',()=>{
 const old={dataset:{svcSw:'local'}};let focused=null;
 const local={dataset:{svcSw:'local'},disabled:false,focus(){focused='local'}};
 const unavailable={dataset:{svcSw:'ytm'},disabled:true,focus(){focused='disabled'}};
 const dd={innerHTML:'',contains:x=>x===old,querySelectorAll:()=>[local,unavailable]};
 const count={textContent:''};const opener={setAttribute(){},focus(){focused='opener'}};
 const providers=[{id:'ytm',conn:false,on:false,free:true,name:'Video catalog'},{id:'local',conn:true,on:false,free:true,name:'My files'}];
 const ctx=vm.createContext({document:{activeElement:old,getElementById:id=>({'srv-dd-list':dd,'srv-dd-count':count,'srv-dd-btn':opener})[id]},
  SERVICES:providers,svc:id=>providers.find(s=>s.id===id),LANG:'en',t:x=>x,SVC_ICONS:{},esc:String});
 vm.runInContext(dropdown+'\nrenderSrvDropdown()',ctx);
 assert.match(dd.innerHTML,/Unavailable/);assert.match(dd.innerHTML,/aria-label="Video catalog" aria-pressed="false" disabled/);
 assert.match(dd.innerHTML,/aria-label="My files" aria-pressed="false"/);assert.equal(focused,'local');
});
