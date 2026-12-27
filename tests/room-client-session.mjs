/* Client room lifecycle against synthetic local replies only. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const start=src.indexOf('function rmWireLobby(box)'),end=src.indexOf('/* ── follower side ── */',start);
assert.ok(start>0&&end>start);const code=src.slice(start,end);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject};};
const flush=()=>new Promise(r=>setImmediate(r));
const track=id=>({id,s:'local',mode:'local',t:id,d:20});
const member=(user_id,role='listener')=>({user_id,role});
const room=(id,owner_id='owner',extra={})=>({id,owner_id,name:id,join_code:'MEOW-'+id,is_private:false,track:null,playing:false,position:0,updated_at:'2026-01-01T00:00:00Z',...extra});
const embedded=(r,mem=[],q=[])=>({data:{...r,room_members:mem,room_queue:q,room_requests:[]}});
const row=id=>({id,position:id,track:track('track'+id)});
function fixture({rpc=()=>undefined,query=()=>undefined,uid='me'}={}){
 const calls=[],toasts=[],painted=[],played=[];const nodes={};let lobby={};
 const makeNodes=()=>{lobby={};for(const k of ['#rmx-mine','#rmx-mine-list','#rmx-open-n','#rmx-list','#rmx-status'])nodes[k]={innerHTML:'',hidden:k==='#rmx-status',textContent:'',querySelector(sel){return sel==='[data-roomid]'&&this.innerHTML.includes('data-roomid')?{}:null}}};
 makeNodes();const box={querySelector:s=>s==='.rmx-lobby'?lobby:nodes[s]||null};
 Object.defineProperty(box,'innerHTML',{set(){makeNodes()},get(){return 'fixture lobby'}});
 const response=meta=>{
  const out=query(meta);calls.push(['query',meta]);
  if(out!==undefined)return Promise.resolve(out);
  if(meta.table==='rooms'&&meta.single)return Promise.resolve(embedded(room(meta.filters.id),[member(ctx.sbUser?.id)]));
  return Promise.resolve({data:[]});
 };
 const sb={rpc:(cmd,args)=>{calls.push(['rpc',cmd,args]);const out=rpc(cmd,args);return Promise.resolve(out===undefined?cmd==='room_heartbeat'?{data:{active:true,role:'listener',owner_id:'owner'}}:cmd==='server_time'?{data:new Date().toISOString()}:{data:null}:out)},from:table=>{
  const meta={table,filters:{},single:false};
  const b={select:x=>{meta.cols=x;return b},eq:(k,v)=>{meta.filters[k]=v;return b},order:()=>b,limit:()=>b,in:(k,v)=>{meta.filters[k]=v;return b},
   update:x=>{meta.patch=x;return b},delete:()=>{meta.remove=true;return b},maybeSingle:()=>{meta.single=true;return response(meta)},then:(yes,no)=>response(meta).then(yes,no)};
  return b;
 }};
 const ctx=vm.createContext({sb,sbUser:{id:uid},sbProfile:null,SOC:{room:null,roomRole:null,roomMembers:[],roomQueue:[],requests:[],roomSkew:0},
  RMX:{follow:true,host:false,seekGen:0,pubWait:null,pubT:0,pubF:false,pubAt:0,again:false,prof:new Map(),memKey:'',qSig:'',lobbySig:'',lobbyUid:uid,usedKey:'',usedAt:0},
  S:{view:'rooms',current:null,playing:false,pos:0},A:{audio:null},SCHEMA:{v:22},LANG:'en',queue:[],fp:{dataset:{open:'false'}},
  document:{hidden:false,addEventListener(){},getElementById:id=>id==='roombody'?box:null},window:{addEventListener(){}},
  setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},
  toast:m=>toasts.push(m),t:x=>x,socialFail:e=>String(e?.message||e),socErrBox:s=>'ERROR '+s,needAuth(){box.innerHTML='auth'},
  rmLobbyHtml:()=>'',rmView(){},rmCard:r=>`<button data-roomid="${r.id}">${r.id}:${r._role||''}:${r.owner_id}:${r.is_private}</button>`,rmCodeFmt:x=>x,rmCodeOk:()=>true,
  rmDj:()=>['owner','dj'].includes(ctx.SOC.roomRole),rmClock:()=>ctx.RMX.host&&['owner','dj'].includes(ctx.SOC.roomRole),
  rmFresh:()=>true,rmKey:x=>x?.id||'',rmWant:r=>r?.position||0,rmNow:()=>Date.now(),rmInCtx:()=>false,
  rmIs:(a,b)=>a?.id===b?.id,rmFollowing:()=>false,rmOwn:f=>f(),rmProg(){},socTimer(){},socClear(){},
  paintRoomShell:()=>painted.push(ctx.SOC.room?.id),paintRoomPlayback(){},paintRoomNow(){},renderFPBody(){},applyRate(){},
  maskProf:x=>x,setTrack:(...args)=>{played.push(args)},go(){},esc:String,msym:()=>'',console:{warn(){}},
 });
 vm.runInContext(code+'\nrmWireLobby=()=>{};',ctx);
 const run=(expr,vars={})=>{Object.assign(ctx,vars);return vm.runInContext(expr,ctx);};
 const setRoom=(r,role='listener',q=[])=>run('SOC.room=r;SOC.roomRole=role;SOC.roomQueue=q',{r,role,q});
 return {ctx,run,setRoom,calls,toasts,painted,played,nodes,box};
}

test('latest successful join wins even if an earlier code reply arrives later',async()=>{
 const a=deferred(),b=deferred();const f=fixture({rpc:(cmd,args)=>cmd==='join_room'?(args.code==='A'?a.promise:b.promise):undefined});
 const first=f.run('joinRoomByCode("A")'),second=f.run('joinRoomByCode("B")');
 b.resolve({data:room('B')});assert.equal(await second,true);a.resolve({data:room('A')});
 assert.equal(await first,false);assert.equal(f.run('SOC.room.id'),'B');
});
test('v22 ghost-join null composite is treated as room gone without starting a heartbeat',async()=>{
 const f=fixture({rpc:cmd=>cmd==='join_room'?{data:{id:null,owner_id:null}}:undefined});
 assert.equal(await f.run('joinRoomByCode("ghost")'),false);assert.equal(f.run('SOC.room'),null);
 assert.equal(f.calls.some(c=>c[0]==='rpc'&&c[1]==='room_heartbeat'),false);
});
test('pending join is scoped to the account that requested it',async()=>{
 const old=deferred();const f=fixture({uid:'A',rpc:cmd=>cmd==='join_room'?old.promise:undefined});
 const first=f.run('joinRoomByCode("A")');f.run('sbUser={id:"C"}');old.resolve({data:room('old-private','A')});
 assert.equal(await first,false);assert.equal(f.run('SOC.room'),null);
});
test('join RPC rejection leaves no room/session and produces a retryable result',async()=>{
 const f=fixture({rpc:cmd=>cmd==='join_room'?Promise.reject(Error('offline bridge')):undefined});
 assert.equal(await f.run('joinRoomByCode("A")'),false);assert.equal(f.run('SOC.room'),null);
 assert.ok(f.toasts.some(x=>x.includes('offline')));
});
test('late profile lookup cannot overwrite roster after switching rooms',async()=>{
 const old=deferred();const f=fixture({query:m=>m.table==='rooms'&&m.single?m.filters.id==='A'?embedded(room('A'),[member('me'),member('old')]):embedded(room('B'),[member('me'),member('new')]):m.table==='profiles'&&m.filters.id?.includes('old')?old.promise:m.table==='profiles'?{data:[{id:'me',username:'Me'},{id:'new',username:'New'}]}:undefined});
 f.setRoom(room('A'));const first=f.run('refreshRoomState()');await flush();
 f.run('rmStop()');f.setRoom(room('B'));await f.run('refreshRoomState()');
 old.resolve({data:[{id:'old',username:'Old'}]});await first;
 assert.equal(f.run('SOC.room.id'),'B');assert.equal(f.run('SOC.roomMembers.some(x=>x.user_id==="old")'),false);
 assert.equal(f.run('SOC.roomMembers.some(x=>x.user_id==="new")'),true);
});
test('newer same-room snapshot cannot be replaced by an older owner/queue reply',async()=>{
 const old=deferred(),fresh=deferred();let count=0;
 const f=fixture({query:m=>m.table==='rooms'&&m.single?(++count===1?old.promise:fresh.promise):undefined});f.setRoom(room('R'));
 const first=f.run('refreshRoomState()'),second=f.run('refreshRoomState()');
 fresh.resolve(embedded(room('R','me'),[member('me','owner')],[row(2)]));await second;
 old.resolve(embedded(room('R','other'),[member('me')],[row(1)]));await first;
 assert.equal(f.run('SOC.room.owner_id'),'me');assert.equal(f.run('SOC.roomRole'),'owner');assert.equal(f.run('SOC.roomQueue[0].id'),2);
});
test('newer heartbeat ownership is not undone by an older row read',async()=>{
 const old=deferred();const f=fixture({query:m=>m.table==='rooms'&&m.single?old.promise:undefined,rpc:cmd=>cmd==='room_heartbeat'?{data:{active:true,owner_id:'me',role:'owner'}}:undefined});
 f.setRoom(room('R','other'));const read=f.run('refreshRoomState()');await f.run('roomHeartbeat()');
 old.resolve(embedded(room('R','other'),[member('me')],[row(1)]));await read;
 assert.equal(f.run('SOC.room.owner_id'),'me');assert.equal(f.run('SOC.roomRole'),'owner');
});
test('late publish acknowledgement from an old same-room session cannot overwrite a rejoin',async()=>{
 const old=deferred();let writes=0;const f=fixture({query:m=>m.patch?(++writes===1?old.promise:{data:room('R','new-owner',{track:track('new')})}):undefined});
 f.setRoom(room('R','me'),'owner');f.run('RMX.host=true;S.current=item;S.playing=true',{item:track('old')});
 const first=f.run('roomPublishNow(true)');f.run('rmStop()');f.setRoom(room('R','new-owner'),'owner');f.run('RMX.host=true;S.current=item',{item:track('new')});
 await f.run('roomPublishNow(true)');assert.equal(writes,2);
 old.resolve({data:room('R','old-owner',{track:track('old')})});await first;
 assert.equal(f.run('SOC.room.owner_id'),'new-owner');assert.equal(f.run('SOC.room.track.id'),'new');
});
test('old room tick in flight does not block the next room tick',async()=>{
 const old=deferred();const f=fixture({query:m=>m.table==='rooms'&&m.single?m.filters.id==='A'?old.promise:embedded(room('B'),[member('me')],[row(5)]):undefined});
 f.setRoom(room('A'));const first=f.run('roomTick()');f.run('rmStop()');f.setRoom(room('B'));
 await f.run('roomTick()');assert.equal(f.run('SOC.roomQueue[0]?.id'),5);
 old.resolve(embedded(room('A'),[member('me')],[row(1)]));await first;
 assert.equal(f.run('SOC.roomQueue[0]?.id'),5);
});
test('room advance begun in old room cannot consume the next room queue',async()=>{
 const old=deferred();const f=fixture({query:m=>m.table==='rooms'&&m.single?old.promise:undefined});
 f.setRoom(room('A'),'owner');const next=f.run('roomAdvance()');f.run('rmStop()');f.setRoom(room('B'),'owner',[row(3)]);
 old.resolve(embedded(room('A'),[member('me','owner')]));assert.equal(await next,false);
 assert.equal(f.run('SOC.roomQueue[0]?.id'),3);assert.equal(f.played.length,0);
});
test('late lobby memberships never render from another account',async()=>{
 const old=deferred();let membership=0;const f=fixture({uid:'A',query:m=>m.table==='room_members'?(++membership===1?old.promise:{data:[]}):{data:[]}});
 const first=f.run('renderRooms()');f.run('sbUser={id:"C"}');await f.run('renderRooms()');
 old.resolve({data:[{role:'owner',rooms:room('OLD-PRIVATE','A',{is_private:true})}]});await first;
 assert.doesNotMatch(f.nodes['#rmx-mine-list'].innerHTML,/OLD-PRIVATE/);
});
test('lobby card repaints when owner role changes without changing member count',async()=>{
 let current='listener';const f=fixture({query:m=>m.table==='room_members'?{data:[{role:current,rooms:room('R',current==='owner'?'me':'other') }]}:{data:[]}});
 await f.run('renderRooms()');assert.match(f.nodes['#rmx-mine-list'].innerHTML,/listener/);current='owner';
 await f.run('renderRooms()');assert.match(f.nodes['#rmx-mine-list'].innerHTML,/owner/);
});
test('failed public room request is not shown as a successful empty lobby',async()=>{
 const f=fixture({query:m=>m.table==='rooms'?{error:Error('connection failed')}:{data:[]}});
 await f.run('renderRooms()');assert.match(f.nodes['#rmx-list'].innerHTML,/Could not refresh rooms.*connection failed/);
});


test('previous successful empty lobby shows error/retry when refresh fails, then repaints on success',async()=>{
 let fail=false;const f=fixture({query:m=>m.table==='rooms'&&fail?{error:Error('connection failed')}:{data:[]}});
 await f.run('renderRooms()');assert.match(f.nodes['#rmx-list'].innerHTML,/rm.empty.t/);
 fail=true;await f.run('renderRooms()');assert.match(f.nodes['#rmx-list'].innerHTML,/Could not refresh rooms/);
 assert.match(f.nodes['#rmx-list'].innerHTML,/data-rmx-retry/);assert.doesNotMatch(f.nodes['#rmx-list'].innerHTML,/rm.empty.t/);
 fail=false;await f.run('renderRooms()');assert.match(f.nodes['#rmx-list'].innerHTML,/rm.empty.t/);
 assert.doesNotMatch(f.nodes['#rmx-list'].innerHTML,/Could not refresh rooms/);
});
test('last confirmed public cards remain with a visible retry notice until a complete refresh',async()=>{
 let fail=false;const f=fixture({query:m=>m.table==='rooms'?(fail?{error:Error('connection failed')}:{data:[room('REAL-ROOM')]}):{data:[]}});
 await f.run('renderRooms()');const before=f.nodes['#rmx-list'].innerHTML;assert.match(before,/REAL-ROOM/);
 fail=true;await f.run('renderRooms()');assert.equal(f.nodes['#rmx-list'].innerHTML,before);
 assert.equal(f.nodes['#rmx-status'].hidden,false);assert.match(f.nodes['#rmx-status'].innerHTML,/Could not refresh rooms.*data-rmx-retry/);
 fail=false;await f.run('renderRooms()');assert.equal(f.nodes['#rmx-status'].hidden,true);assert.equal(f.nodes['#rmx-list'].innerHTML,before);
});
