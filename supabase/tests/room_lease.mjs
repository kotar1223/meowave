import assert from 'node:assert/strict';

// Exercise the actual API role and JWT identity, not only the schema owner.
// Time is advanced deterministically in the disposable fixture, no sleeps.
export async function testRoomLease(db,ids) {
  const one=async(s,p=[]) => (await db.query(s,p)).rows[0];
  const v=async(s,p=[]) => (await one(s,p)).v;
  const count=async(s,p=[]) => (await db.query(s,p)).rows.length;
  const admin=()=>db.exec('reset role');
  const auth=async i=>{
    await admin(); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[i]]);
    await db.exec('set role authenticated');
  };
  const expire=async(r,i)=> {await admin(); await db.query("update public.room_members set last_seen_at=clock_timestamp()-interval '121 sec' where room_id=$1 and user_id=$2",[r,ids[i]]);};
  const create=(name,priv=false)=>one('select id,join_code from public.create_room($1,$2)',[name,priv]);
  const join=(code)=>v('select (public.join_room($1)).id as v',[code]);
  const joinId=r=>v('select (public.join_room_by_id($1)).id as v',[r]);
  const role=(r,i)=>v('select role as v from public.room_members where room_id=$1 and user_id=$2',[r,ids[i]]);
  const owner=r=>v('select owner_id as v from public.rooms where id=$1',[r]);
  const beat=r=>v('select public.room_heartbeat($1) as v',[r]);
  const deny=fn=>assert.rejects(fn,e=>e.code==='42501');
  await db.exec(`grant usage on schema auth to authenticated;
    grant select,insert,update,delete on public.rooms,public.room_members,public.room_requests,public.room_queue to authenticated;
    grant usage,select on sequence public.room_queue_id_seq, public.room_requests_id_seq to authenticated;`);
  for(const name of ['join_room(text)','join_room_by_id(uuid)','room_heartbeat(uuid)','set_room_role(uuid,uuid,text)','approve_request(bigint)','decline_request(bigint)']) {
    assert.equal(await v("select has_function_privilege('anon',$1,'execute') as v",['public.'+name]),false);
  }
  await auth(0); const {id:r,join_code:c}=await create('Night lease');
  await auth(1); assert.equal(await join(c),r);
  await auth(2); assert.equal(await join(c),r);
  await auth(0); await db.query("select public.set_room_role($1,$2,'dj')",[r,ids[1]]);
  await db.query("update public.rooms set playing=true,position=40,track='{}' where id=$1",[r]);
  const anchor=await v('select updated_at as v from public.rooms where id=$1',[r]);
  await db.query("update public.rooms set topic='metadata only',updated_at=clock_timestamp()+interval '1 day' where id=$1",[r]);
  assert.equal((await v('select updated_at as v from public.rooms where id=$1',[r])).toISOString(),anchor.toISOString());
  await expire(r,0); await auth(0);
  assert.equal(await count('delete from public.rooms where id=$1 returning id',[r]),0,'expired owner cannot destroy active room');
  assert.equal(await count('delete from public.room_members where room_id=$1 and user_id=$2 returning user_id',[r,ids[1]]),0,'expired owner cannot kick');
  await assert.rejects(()=>db.query("select public.set_room_role($1,$2,'dj')",[r,ids[2]]),/expired/);
  assert.equal(await join(c),r,'expired owner can explicitly rejoin as listener');
  assert.equal(await owner(r),ids[1]);
  assert.equal(await role(r,0),'listener');
  assert.equal((await v('select updated_at as v from public.rooms where id=$1',[r])).toISOString(),anchor.toISOString());
  // In-lease rejoin is idempotent and keeps valid DJ privileges; out-of-lease
  // rejoin by public ID gets a fresh listener role.
  await auth(1); await db.query("select public.set_room_role($1,$2,'dj')",[r,ids[2]]);
  await auth(2); assert.equal(await joinId(r),r); assert.equal(await role(r,2),'dj');
  await expire(r,2); await auth(2); assert.equal(await joinId(r),r); assert.equal(await role(r,2),'listener');
  await auth(0);
  await deny(()=>db.query("insert into public.room_requests(room_id,user_id,track,status) values($1,$2,'{}','approved')",[r,ids[0]]));
  const req=await v("insert into public.room_requests(room_id,user_id,track) values($1,$2,'{}') returning id as v",[r,ids[0]]);
  await auth(1);
  await deny(()=>db.query("insert into public.room_queue(room_id,added_by,track) values($1,$2,'{}')",[r,ids[0]]));
  assert.equal(await v('select public.approve_request($1) as v',[req]),true);
  assert.equal(await v('select public.approve_request($1) as v',[req]),false);
  assert.equal(await v('select public.decline_request($1) as v',[req]),false);
  const row=await one('select id,added_by,track from public.room_queue where room_id=$1',[r]);
  assert.equal(row.added_by,ids[0]);
  assert.deepEqual(row.track,{});
  const changed=await one("update public.room_queue set added_by=$2,track='{\"spoof\":true}',position=2 where id=$1 returning added_by,track,position",[row.id,ids[1]]);
  assert.equal(changed.added_by,ids[0]); assert.deepEqual(changed.track,{}); assert.equal(changed.position,2);
  const ownQueue=await one("insert into public.room_queue(room_id,added_by,track,position) values($1,$2,'{}',3) returning id",[r,ids[1]]);
  assert.equal(await count('delete from public.room_queue where id=$1 returning id',[ownQueue.id]),1);
  await expire(r,1); await auth(1);
  assert.equal((await beat(r)).active,false); // expired heartbeat performs cleanup
  await admin(); assert.equal(await owner(r),ids[0]);
  assert.equal(await count('select 1 from public.room_members where room_id=$1 and user_id=$2',[r,ids[1]]),0);
  await auth(0); assert.equal(await count('delete from public.rooms where id=$1 returning id',[r]),1,'active owner can explicitly close room');
  // Fully expired rooms do not get resurrected during a cron outage.
  await auth(0); const alone=await create('Ghost code');
  await expire(alone.id,0); await auth(1); assert.equal(await join(alone.join_code),null);
  await admin(); assert.equal(await count('select id from public.rooms where id=$1',[alone.id]),0);
  await auth(0); const alone2=await create('Ghost id');
  await expire(alone2.id,0); await auth(1); assert.equal(await joinId(alone2.id),null);
  await admin(); assert.equal(await count('select id from public.rooms where id=$1',[alone2.id]),0);
  await auth(0); const alone3=await create('Ghost heartbeat');
  await expire(alone3.id,0); await auth(0); assert.equal((await beat(alone3.id)).active,false);
  await admin(); assert.equal(await count('select id from public.rooms where id=$1',[alone3.id]),0);
  await auth(0); const privateRoom=await create('Private lease',true);
  await auth(1); await join(privateRoom.join_code);
  await expire(privateRoom.id,0); await auth(0);
  assert.equal(await count('select id from public.rooms where id=$1',[privateRoom.id]),0,'expired owner cannot see private room');
  await assert.rejects(()=>joinId(privateRoom.id),/private/);
  assert.equal(await join(privateRoom.join_code),privateRoom.id);
  assert.equal(await owner(privateRoom.id),ids[1]);
  await auth(1); await db.query('select public.leave_room($1)',[privateRoom.id]);
  await auth(0); await db.query('select public.leave_room($1)',[privateRoom.id]);
  await admin();
  console.log('Passed: expired owner cannot destroy/kick/promote or see private room; stale roles do not revive on join; ghost room removal by join/heartbeat; stable playback clock; queue authorship and request decisions under API roles.');
}
