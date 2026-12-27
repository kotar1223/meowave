import assert from 'node:assert/strict';

// Same disposable real SQL database and payment ledger as the v20 suite.
export async function testUnlinkedSupport(db,ids){
  const one=async(s,p=[]) => (await db.query(s,p)).rows[0];
  const val=async(s,p=[]) => (await one(s,p)).v;
  const rpc=(s,p=[])=>val('select public.'+s+' as v',p);
  const admin=()=>db.exec('reset role');
  const bot=()=>db.exec('reset role; set role service_role');
  const auth=async id=>{await admin();await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
  const rejects=(fn,code)=>assert.rejects(fn,e=>e.code===code);
  const payer=775500,uid=ids[2];
  const invoice=(amount,tg=payer)=>rpc('support_open_anonymous_invoice($1,$2)',[tg,amount]);
  const check=(id,tg,amount,q)=>rpc('support_check_invoice($1,$2,$3,$4)',[id,tg,amount,q]);
  const pay=(id,tg,amount,charge)=>rpc('support_record_payment($1,$2,$3,$4)',[id,tg,amount,charge]);
  const refund=c=>rpc('support_record_refund($1)',[c]);
  const status=tg=>rpc('support_bot_status($1)',[tg]);
  await admin();
  assert.equal(await val('select allow_unlinked as v from mw_support.config'),false);
  for(const role of ['anon','authenticated']){
    for(const f of ['support_open_anonymous_invoice(bigint,integer)','support_bot_status(bigint)'])
      assert.equal(await val("select has_function_privilege($1,$2,'execute') as v",[role,'public.'+f]),false);
  }
  await bot();
  await rejects(()=>invoice(1),'MW006');
  await rejects(()=>db.exec('update mw_support.config set allow_unlinked=true'),'42501');
  assert.deepEqual(await status(payer),{linked:false,stars:0});
  assert.equal(await rpc('support_open_invoice($1,$2)',[payer,1]),null);
  await admin(); await db.exec('update mw_support.config set allow_unlinked=true where singleton'); await bot();
  const i=await invoice(1000);
  assert.equal(i,await invoice(1000)); // same amount/mode reuses short-lived invoice
  await rejects(()=>pay(i,payer,1000,'anon-charge'),'MW001');
  assert.equal(await check(i,payer+1,1000,'anon-wrong-user'),false);
  assert.equal(await check(i,payer,999,'anon-wrong-amount'),false);
  assert.equal(await check(i,payer,1000,'anon-checkout'),true);
  assert.equal(await check(i,payer,1000,'anon-new-checkout'),false);
  assert.equal(await pay(i,payer,1000,'anon-charge'),null);
  assert.equal(await pay(i,payer,1000,'anon-charge'),null);
  assert.deepEqual(await status(payer),{linked:false,stars:0});
  // Later profile linking never claims a previous payment without perks.
  await auth(uid);
  const link=await rpc('support_link_token()');
  await bot(); assert.equal(await rpc('support_link_telegram($1,$2)',[link,payer]),true);
  assert.deepEqual(await status(payer),{linked:true,stars:0});
  await auth(uid);
  assert.equal((await rpc('support_my_status()')).stars,0);
  assert.equal(await rpc('support_has_beta()'),false);
  assert.equal(await val("select count(*)::int as v from public.user_badges where user_id=$1 and badge_id in ('supporter','verified_supporter','supporter_plus','patron')",[uid]),0);
  await bot();
  const linked=await rpc('support_open_invoice($1,$2)',[payer,1]);
  assert.equal(await check(linked,payer,1,'linked-q'),true);
  await rejects(()=>pay(linked,payer,1,'anon-charge'),'MW003');
  assert.equal(Number(await pay(linked,payer,1,'linked-charge')),1);
  // A donor who already linked can still consciously opt out. Linked total and
  // refund for the unrelated unlinked charge stay entirely separate.
  assert.equal(await refund('anon-charge'),null);
  assert.equal(await refund('anon-charge'),null);
  const noPerks=await invoice(1);
  assert.notEqual(noPerks,linked);
  assert.equal(await check(noPerks,payer,1,'no-perks-q'),true);
  await rejects(()=>pay(noPerks,payer,1,'linked-charge'),'MW003');
  assert.equal(await refund('late-anon-refund'),null);
  assert.equal(await pay(noPerks,payer,1,'late-anon-refund'),null);
  assert.deepEqual(await status(payer),{linked:true,stars:1});
  await admin();
  assert.deepEqual(await one('select user_id,support_kind,refunded from mw_support.invoices where id=$1',[i]),
    {user_id:null,support_kind:'unlinked',refunded:true});
  assert.equal((await one('select refunded from mw_support.invoices where id=$1',[noPerks])).refunded,true);
  // Disable new checkout and invoice creation, while accepting already-
  // authorized payments/refunds. Linked payments remain operational.
  await bot();
  const already=await invoice(2), outstanding=await invoice(3);
  assert.equal(await check(already,payer,2,'already-q'),true);
  await admin();await db.exec('update mw_support.config set allow_unlinked=false');await bot();
  assert.equal(await check(outstanding,payer,3,'outstanding-q'),false);
  await rejects(()=>invoice(4),'MW006');
  assert.equal(await pay(already,payer,2,'late-authorized'),null);
  assert.equal(await refund('late-authorized'),null);
  assert.deepEqual(await status(payer),{linked:true,stars:1});
  await admin();
  assert.equal(await val('select count(*)::int as v from mw_support.invoices where support_kind=\'unlinked\' and user_id is not null'),0);
  assert.equal(await val('select allow_unlinked as v from mw_support.config'),false);
  console.log('Passed: optional unlinked support default off; private payer ledger; exact checkout; duplicate/late/refunded receipts across both modes; no badges, linked total or retroactive claim; safe disabling.');
}
