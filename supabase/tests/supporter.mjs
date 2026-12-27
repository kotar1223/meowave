// Runs on the same fresh, schema-installed PGlite DB as lifecycle.mjs.
// Switch actual SQL roles for privilege/RLS tests instead of trusting an
// admin-only simulation. All identifiers and amounts below are local fixtures.
import assert from 'node:assert/strict';
import {testUnlinkedSupport} from './supporter_unlinked.mjs';

export async function testSupporters(db, ids) {
  const one=async(s,params=[]) => (await db.query(s,params)).rows[0];
  const v=async(s,params=[]) => (await one(s,params)).v;
  const rpc=(s,p=[]) => v('select public.'+s+' as v',p);
  const auth=async i => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[i]]);
    await db.exec('set role authenticated');
  };
  const bot=async()=>db.exec('reset role; set role service_role');
  const admin=async()=>db.exec('reset role');
  const owned=async uid=> (await db.query("select badge_id from public.user_badges where user_id=$1 and badge_id in ('supporter','verified_supporter','supporter_plus','patron') order by badge_id",[uid])).rows.map(r=>r.badge_id);
  const [u]=ids; const tg=12345;
  // Supabase's normal Data API table grants; mw_support itself never grants
  // access. Add permissive storage policies to verify the restrictive beta
  // guards still protect files even alongside another app's broad policy.
  await db.exec(`
    grant usage on schema auth,storage to anon,authenticated;
    grant select on public.profiles,public.user_badges,public.friendships to anon,authenticated;
    grant select,insert,update,delete on storage.objects to anon,authenticated;
    create policy test_broad_storage on storage.objects for all to authenticated,anon using(true) with check(true);
    insert into storage.objects(bucket_id,name) values('closed-beta','test-only.bin');
  `);
  const visibleBeta=()=>v("select count(*)::int as v from storage.objects where bucket_id='closed-beta'");
  const wall=()=>db.query("select * from public.support_patron_wall()").then(r=>r.rows);
  const expectRejected=async(fn,code)=>{
    await assert.rejects(fn,e=>e.code===code);
  };
  for (const role of ['anon','authenticated']) {
    assert.equal(await v("select has_schema_privilege($1,'mw_support','usage') as v",[role]),false);
    assert.equal(await v("select has_function_privilege($1,'public.owns_badge(uuid,text)','execute') as v",[role]),false);
    const funcs=['support_open_invoice(bigint,integer)','support_check_invoice(uuid,bigint,integer,text)',
      'support_record_payment(uuid,bigint,integer,text)','support_record_refund(text)',
      'support_configure_bot(text,bigint,boolean)','support_is_merchant(bigint,boolean)','support_link_telegram(text,bigint)'];
    for(const f of funcs) assert.equal(await v("select has_function_privilege($1,$2,'execute') as v",[role,'public.'+f]),false);
  }
  assert.equal(await v("select public as v from storage.buckets where id='closed-beta'"),false);
  await db.exec('set role anon');
  assert.equal(await visibleBeta(),0);
  await expectRejected(()=>rpc('support_my_status()'),'42501');
  await admin(); await bot();
  assert.equal(await v("select to_regprocedure('public.support_configure_bot(text)') is null as v"),true);
  const configure=(name,id=98765,test=true)=>rpc('support_configure_bot($1,$2,$3)',[name,id,test]);
  const merchant=(id=98765,test=true)=>rpc('support_is_merchant($1,$2)',[id,test]);
  assert.equal(await merchant(),false);
  await configure('MeowaveTestBot');
  assert.equal(await merchant(),true);
  assert.equal(await merchant(98766,true),false);
  assert.equal(await merchant(98765,false),false);
  await configure('UpdatedTestBot');
  await expectRejected(()=>configure('OtherTestBot',98766,true),'MW005');
  await expectRejected(()=>configure('OtherTestBot',98765,false),'MW005');
  await auth(0); assert.equal((await rpc('support_my_status()')).bot_username,'UpdatedTestBot');
  await bot(); await configure('MeowaveTestBot');
  await auth(0);
  assert.deepEqual(await rpc('support_my_status()'),{stars:0,linked:false,bot_username:'MeowaveTestBot'});
  assert.equal(await visibleBeta(),0);
  const rotated=await rpc('support_link_token()'), token=await rpc('support_link_token()');
  assert.match(token,/^[a-f0-9]{48}$/);
  await bot();
  assert.equal(await rpc('support_link_telegram($1,$2)',[rotated,tg]),false);
  assert.equal(await rpc('support_link_telegram($1,$2)',[token,tg]),true);
  assert.equal(await rpc('support_link_telegram($1,$2)',[token,tg]),false);
  await auth(1);
  const user2Token=await rpc('support_link_token()');
  await bot();
  assert.equal(await rpc('support_link_telegram($1,$2)',[user2Token,tg]),false);
  assert.equal(await rpc('support_link_telegram($1,$2)',[user2Token,tg+1]),true);
  assert.equal(await rpc('support_open_invoice($1,$2)',[tg+2,1]),null);
  await assert.rejects(()=>rpc('support_open_invoice($1,$2)',[tg,0]));
  const inv=async n=>rpc('support_open_invoice($1,$2)',[tg,n]);
  const check=(id,t,n,checkout)=>rpc('support_check_invoice($1,$2,$3,$4)',[id,t,n,checkout]);
  const capture=(id,n,charge)=>rpc('support_record_payment($1,$2,$3,$4)',[id,tg,n,charge]).then(Number);
  const refund=c=>rpc('support_record_refund($1)',[c]);
  const i1=await inv(1);
  assert.equal(i1,await inv(1));
  assert.equal(await check(i1,tg+1,1,'q1'),false);
  assert.equal(await check(i1,tg,99,'q1'),false);
  await expectRejected(()=>capture(i1,1,'charge1'),'MW001');
  assert.equal(await check(i1,tg,1,'q1'),true);
  assert.equal(await check(i1,tg,1,'q1'),true);
  assert.equal(await check(i1,tg,1,'newQ'),false);
  assert.equal(await capture(i1,1,'charge1'),1);
  assert.equal(await capture(i1,1,'charge1'),1);
  assert.equal(await check(i1,tg,1,'q1'),false);
  await expectRejected(()=>capture(i1,1,'differentCharge'),'MW002');
  const pay=async(n,id)=>{
    const invoice=await inv(n);
    assert.equal(await check(invoice,tg,n,'q'+id),true);
    return [invoice,await capture(invoice,n,'charge'+id)];
  };
  await auth(0);
  assert.deepEqual(await owned(u),[]);
  assert.equal((await rpc('support_my_status()')).stars,1);
  await bot();
  const i2=await inv(99);
  assert.equal(await check(i2,tg,99,'q2'),true);
  await expectRejected(()=>capture(i2,99,'charge1'),'MW003');
  assert.equal(await capture(i2,99,'charge2'),100);
  await auth(0); assert.deepEqual(await owned(u),['supporter']);
  await bot(); await pay(150,3);
  await auth(0); assert.deepEqual(await owned(u),['supporter','verified_supporter']);
  await bot(); await pay(250,4);
  await auth(0); assert.deepEqual(await owned(u),['supporter','supporter_plus','verified_supporter']);
  await bot(); await pay(499,5);
  await auth(0); assert.equal(await visibleBeta(),0);
  assert.equal(await rpc('support_has_beta()'),false);
  await bot(); const [i6,total]=await pay(1,6); assert.equal(total,1000);
  await auth(0);
  assert.equal(await rpc('support_has_beta()'),true);
  assert.equal(await visibleBeta(),1);
  // A supporter can fetch the owner's build, never upload, replace or remove it.
  await expectRejected(()=>db.query("insert into storage.objects(bucket_id,name) values('closed-beta','not-an-owner-upload.bin')"),'42501');
  assert.equal((await db.query("update storage.objects set name='different.bin' where bucket_id='closed-beta' returning id")).rows.length,0);
  assert.equal((await db.query("delete from storage.objects where bucket_id='closed-beta' returning id")).rows.length,0);
  assert.deepEqual(await wall(),[]);
  assert.deepEqual(await owned(u),['patron','supporter','supporter_plus','verified_supporter']);
  await auth(1); assert.deepEqual(await owned(u),[]);
  await admin(); await db.query("select set_config('request.jwt.claim.sub','',false)"); await db.exec('set role anon');
  assert.deepEqual(await owned(u),[]);
  await auth(0); await rpc('set_equipped_badges($1)',[['patron','supporter']]);
  assert.equal((await wall())[0].user_id,u);
  await auth(1); assert.deepEqual(await owned(u),['patron','supporter']);
  await admin(); await db.query("select set_config('request.jwt.claim.sub','',false)"); await db.exec('set role anon');
  assert.deepEqual(await owned(u),['patron','supporter']);
  await admin(); await db.query("update public.profiles set privacy=jsonb_build_object('username','none') where id=$1",[u]);
  await auth(1); assert.deepEqual(await wall(),[]);
  // Private profile usernames do not leak even when a badge is worn.
  await admin(); await db.query("update public.profiles set privacy='{}',is_public=false where id=$1",[u]);
  await auth(1); assert.deepEqual(await wall(),[]);
  assert.deepEqual(await owned(u),[]);
  assert.deepEqual(await rpc('support_my_status()'),{stars:0,linked:true,bot_username:'MeowaveTestBot'});
  assert.equal(await visibleBeta(),0);
  await bot(); assert.equal(Number(await refund('charge6')),999);
  assert.equal(Number(await refund('charge6')),999);
  assert.equal(await capture(i6,1,'charge6'),999);
  await auth(0);
  assert.equal((await owned(u)).includes('patron'),false);
  assert.equal((await v('select equipped_badges as v from public.profiles where id=$1',[u])).includes('patron'),false);
  assert.equal(await visibleBeta(),0);
  await bot();
  assert.equal(await refund('outOfOrder'),null);
  const late=await inv(1);
  assert.equal(await check(late,tg,1,'late'),true);
  assert.equal(await capture(late,1,'outOfOrder'),999);
  await auth(0); assert.equal(await visibleBeta(),0);
  await admin(); await db.exec('drop policy test_broad_storage on storage.objects');
  await testUnlinkedSupport(db,ids);
  console.log('Passed: bot ID/mode pinning; private, server-only receipts; link ownership/rotation; 1-Star and cumulative 100/250/500/1000; exclusive checkout; duplicate/late/refunded receipts; opted-in support tier visibility & Patron wall; real-role beta Storage access.');
}
