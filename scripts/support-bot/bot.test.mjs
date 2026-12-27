import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm, stat} from 'node:fs/promises';
import {join} from 'node:path'; import {tmpdir} from 'node:os';
import {makeHandler, settle, parseAmount} from './bot.mjs';
import {makeQueue} from './queue.mjs';
import {config, clients, processBatch, inspectIdentity} from './main.mjs';

const id='951bf68d-5e82-41eb-9b48-fb507318b25b', tg=124;
const msg=(text, extras={})=>({update_id:41,message:{from:{id:tg,is_bot:false},chat:{id:tg,type:'private'},text,...extras}});
const checkout=(extra={})=>({update_id:42,pre_checkout_query:{id:'query-id',from:{id:tg},currency:'XTR',invoice_payload:'mw:'+id,total_amount:7,...extra}});
const receipt={currency:'XTR',invoice_payload:'mw:'+id,total_amount:7,telegram_payment_charge_id:'fake-receipt'};
const callback=(data,chat_id=tg)=>({update_id:43,callback_query:{id:'button-id',data,from:{id:tg},
  message:{chat:{id:chat_id,type:'private'}}}});
function harness(custom={}) {
  const calls={api:[],rpc:[],queue:[]};
  const api=async(...args)=>{calls.api.push(args);return custom.api?.(...args)??true;};
  const rpc=async(...args)=>{calls.rpc.push(args);return custom.rpc ? custom.rpc(...args) :
    ['support_open_invoice','support_open_anonymous_invoice'].includes(args[0]) ? id : true;};
  const enqueue=async r=>{calls.queue.push(r);if(custom.enqueue)await custom.enqueue(r);};
  return {calls,handle:makeHandler({api,rpc,enqueue,supportContact:'@test_operator',username:'MeowaveTestBot',enableUnlinked:custom.enableUnlinked??false})};
}
test('direct account link consumes only a single 48-hex token, never chat forwards or groups',async()=>{
  const {handle,calls}=harness();
  const token='d'.repeat(48);
  for(const extras of [{chat:{type:'supergroup',id:-1}},{from:{id:420}},{forward_origin:{}},{via_bot:{id:4}}])
    await handle(msg('/start '+token,extras));
  await handle(msg('/start@UnrelatedBot '+token)); await handle(msg('/start oops'));
  assert.equal(calls.rpc.length,0);
  await handle(msg('/start '+token));assert.deepEqual(calls.rpc,[['support_link_telegram',{token,tg}]]);
});
test('a linked account can reopen the donate prompt, payment support provides a monitored contact',async()=>{
  const {handle,calls}=harness();await handle(msg('/start donate'));await handle(msg('/paysupport'));await handle(msg('/terms'));
  assert.match(calls.api[0][1].text,/\/donate/);assert.match(calls.api[1][1].text,/@test_operator/);
  assert.match(calls.api[2][1].text,/Telegram не решает/);
});
test('every positive custom whole amount including 1 is supported, terms precede payment',async()=>{
  for (const n of [1,7,100,250,499,1000,12345]) {
    const {handle,calls}=harness();
    await handle(msg('/donate '+n));
    assert.equal(calls.rpc.length,0); assert.equal(calls.api.length,1); assert.equal(calls.api[0][0],'sendMessage');
    const data=calls.api[0][1].reply_markup.inline_keyboard[0][0].callback_data;
    await handle(callback(data)); assert.equal(calls.rpc[0][0],'support_open_invoice');
    assert.deepEqual(calls.rpc[0][1],{tg,amount:n});
    const p=calls.api.find(c=>c[0]==='sendInvoice')[1];
    assert.deepEqual(p.prices,[{label:'Поддержка проекта',amount:n}]);assert.equal(p.currency,'XTR');assert.equal(p.chat_id,tg);
    assert.equal(p.payload,'mw:'+id);assert.equal(p.provider_token,'');assert.ok(p.start_parameter);
    assert.equal(p.subscription_period,undefined);
  }
});
test('invalid amounts and callbacks for another user or terms version produce no invoice',async()=>{
  const {handle,calls}=harness();
  for(const arg of ['0','-1','1.5','2e2','NaN','2147483648']) await handle(msg('/donate '+arg));
  for(const data of ['accept:v2:linked:999:77','accept:v1:124:1','accept:v2:linked:124:-1','accept:v2:linked:124:2e2','accept:v2:invalid:124:1']) await handle(callback(data));
  await handle(callback('accept:v2:linked:124:77',999));
  assert.equal(calls.rpc.length,0);assert.equal(calls.api.some(([k])=>k==='sendInvoice'),false);
});
test('not linked: no invoice issued',async()=>{
  const {handle,calls}=harness({rpc:()=>null});await handle(callback('accept:v2:linked:124:77'));
  assert.equal(calls.api.some(([k])=>k==='sendInvoice'),false);
});
test('pre-checkout reserves exact user/invoice/amount/query; denial and DB outage fail closed, never award',async()=>{
  const {handle,calls}=harness();
  await handle(checkout());assert.deepEqual(calls.rpc[0].slice(0,2),
    ['support_check_invoice',{invoice:id,tg,amount:7,checkout:'query-id'}]);
  assert.equal(calls.api[0][1].ok,true);assert.equal(calls.queue.length,0);
  for(const fields of [{currency:'USD'},{invoice_payload:'bad'},{total_amount:0}]) await handle(checkout(fields));
  for (const l of calls.api.slice(1)) assert.equal(l[1].ok,false);
  for (const fn of [()=>false,()=>{throw new Error('offline');}]) {
    const bad=harness({rpc:fn});await bad.handle(checkout());assert.equal(bad.calls.api[0][1].ok,false);
  }
});
test('only Telegram successful_payment and refund messages are durably handed off; never arbitrary text',async()=>{
  const {handle,calls}=harness();
  await handle(msg(JSON.stringify({successful_payment:receipt})));
  await handle(msg('',{successful_payment:receipt,forward_origin:{}}));
  await handle(msg('',{successful_payment:{...receipt,currency:'USD'}}));
  assert.deepEqual(calls.queue,[]);
  await handle(msg('',{successful_payment:receipt})); assert.deepEqual(calls.queue[0],
    {id:41,kind:'payment',charge:'fake-receipt',invoice:id,tg,amount:7});
  await handle(msg('',{from:undefined,refunded_payment:receipt})); assert.deepEqual(calls.queue[1],{id:41,kind:'refund',charge:'fake-receipt'});
  await handle(msg('',{successful_payment:{...receipt,telegram_payment_charge_id:null}}));
  assert.equal(calls.queue[2].kind,'review'); assert.equal(calls.queue[2].charge,null);
  const calls2=[];const rpc=(...args)=>{calls2.push(args);return 123;};
  assert.equal(await settle(calls.queue[0],rpc),123); await settle(calls.queue[1],rpc);
  assert.deepEqual(calls2,[['support_record_payment',{invoice:id,tg,amount:7,charge:'fake-receipt'}],['support_record_refund',{charge:'fake-receipt'}]]);
});
test('batch prioritizes prechecks, does not advance over a failed spool write',async()=>{
  const h=harness({enqueue:()=>{throw new Error('disk full');}});
  await assert.rejects(processBatch([msg('',{successful_payment:receipt}),checkout()],h.handle),/disk full/);
  assert.equal(h.calls.api[0][0],'answerPreCheckoutQuery');
  assert.equal(await processBatch([msg('/help'),checkout()],harness().handle),43);
  assert.equal(await processBatch([],h.handle),undefined);
});
test('spool survives restart and deduplicates pending updates; notifications cannot block settlement',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mw-spool-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const r={kind:'payment',id:111,charge:'fake-receipt',invoice:id,tg,amount:7};
  let offline=true,count=0,now=0;
  const opts={now:()=>now,rpc:async()=>{if(offline)throw new Error('offline');count++;return 7;},notify:async()=>{throw new Error('blocked');}};
  const q=await makeQueue(root,opts);await q.enqueue(r);await q.enqueue(r);
  assert.deepEqual(await readdir(join(root,'pending')),['111.json']);
  assert.equal((await stat(join(root,'pending','111.json'))).mode & 0o777,0o600);
  await q.drain();assert.equal(count,0);
  offline=false;now=10000;
  const restarted=await makeQueue(root,opts);await restarted.drain();
  assert.equal(count,1);assert.deepEqual(await readdir(join(root,'pending')),[]);
});
test('permanent receipt conflicts are retained for private operator review',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mw-review-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const q=await makeQueue(root,{rpc:async()=>{throw Object.assign(new Error('collision'),{code:'MW003'});},notify:async()=>{}});
  await q.enqueue({kind:'refund',id:2,charge:'fake'}); await q.drain();
  assert.deepEqual(await readdir(join(root,'pending')),[]);assert.deepEqual(await readdir(join(root,'review')),['2.json']);
});
test('transport: TLS Telegram API and exact configured project, no credential redirects or raw error logging',async()=>{
  const env={TEST_TELEGRAM_BOT_TOKEN:'123:exampleabc0123456789test',TEST_SUPABASE_URL:'https://test-project.example',TEST_SUPABASE_SECRET_KEY:'sb_secret_test_only',
    SUPPORT_STATE_DIR:'/tmp/test',SUPPORT_CONTACT:'@test_operator',TELEGRAM_TEST_ENV:'1'};
  const c=config(env);assert.throws(()=>config({...env,TEST_SUPABASE_URL:'http://untrusted.invalid'}));
  assert.throws(()=>config({...env,TEST_SUPABASE_URL:undefined,SUPABASE_URL:'https://prod.invalid'}));
  assert.throws(()=>config({...env,SUPABASE_URL:env.TEST_SUPABASE_URL}));
  assert.throws(()=>config({...env,TEST_SUPABASE_SECRET_KEY:undefined,SUPABASE_SECRET_KEY:'sb_secret_prod'}));
  assert.throws(()=>config({...env,TEST_TELEGRAM_BOT_TOKEN:undefined,TELEGRAM_BOT_TOKEN:env.TEST_TELEGRAM_BOT_TOKEN}));
  const requests=[];const {api,rpc}=clients(c,async(u,o)=>{requests.push([u,o]);
    return new Response(JSON.stringify(u.includes('telegram.org')?{ok:true,result:true}:true));});
  await api('getMe');await rpc('support_configure_bot',{username:'testbot',bot_id:Number(c.botId),is_test:c.test});
  assert.equal(requests[0][0],'https://api.telegram.org/bot'+c.token+'/test/getMe');assert.equal(requests[0][1].redirect,'error');
  assert.equal(requests[1][0],env.TEST_SUPABASE_URL+'/rest/v1/rpc/support_configure_bot');
  assert.equal(requests[1][1].headers.apikey,c.secret);assert.equal(requests[1][1].headers.authorization,undefined);
  const nope=clients(c,async(u)=>{throw new Error('boom: '+u);});
  await assert.rejects(nope.api('getUpdates'),e=>!e.message.includes(c.token));
});
test('operator refund is a read-only preview by default; exact purchaser, invoice, consent, no blind retries',async()=>{
  const {operatorRefund}=await import('./refund.mjs');
  const source={type:'user',transaction_type:'invoice_payment',user:{id:tg},invoice_payload:'mw:'+id};
  const rows=[{id:'test-charge',amount:7,source}],calls=[],rpcCalls=[];
  const opts={charge:'test-charge',payer:tg,merchantMatches:async()=>true,api:async(k,p)=>{calls.push([k,p]);return k==='getStarTransactions'?{transactions:rows}:true;},
    rpc:async(...a)=>{rpcCalls.push(a);return 0;}};
  assert.equal((await operatorRefund(opts)).state,'preview'); assert.equal(rpcCalls.length,0);
  assert.equal((await operatorRefund({...opts,apply:true})).state,'preview');
  assert.equal(calls.some(([k])=>k==='refundStarPayment'),false);
  await assert.rejects(operatorRefund({...opts,payer:999}),/No matching/);
  await assert.rejects(operatorRefund({...opts,apply:true,merchantMatches:async()=>false,confirm:async()=>true}),/Ledger not bound/);
  assert.equal(calls.some(([k])=>k==='refundStarPayment'),false);
  assert.equal(rpcCalls.length,0);
  assert.equal((await operatorRefund({...opts,apply:true,confirm:async()=>true})).state,'refunded');
  assert.equal(calls.filter(([k])=>k==='refundStarPayment').length,1);
  assert.deepEqual(rpcCalls[0],['support_record_refund',{charge:'test-charge'}]);
  rows.push({id:'test-charge',amount:7,receiver:{...source}});
  assert.equal((await operatorRefund({...opts,apply:true,confirm:async()=>true})).state,'already-refunded-synced');
  assert.equal(calls.filter(([k])=>k==='refundStarPayment').length,1);
});

test('startup checks official bot identity, mode and webhook before pinning this merchant',async()=>{
  const c={botId:'81234',test:true,contact:'@project_operator'},me={is_bot:true,id:81234,username:'MeowaveTestBot'};
  const api=async k=>k==='getMe'?me:{url:''};
  assert.deepEqual(await inspectIdentity(c,api),{username:me.username,bot_id:me.id,is_test:true});
  await assert.rejects(inspectIdentity({...c,botId:'99'},api),/identity/);
  await assert.rejects(inspectIdentity({...c,contact:'@MeowaveTestBot'},api),/person/);
  await assert.rejects(inspectIdentity(c,async k=>k==='getMe'?me:{url:'https:\/\/example.invalid/hook'}),/Webhook/);
});

test('quick donation presets only show fresh amount-bound terms, no invoice until acceptance',async()=>{
  const {handle,calls}=harness();
  await handle(msg('/donate'));
  const button=calls.api[0][1].reply_markup.inline_keyboard[0][0];
  assert.equal(button.text,'25 ⭐');
  await handle(callback(button.callback_data));
  assert.equal(calls.rpc.length,0);
  const agree=calls.api.findLast(x=>x[0]==='sendMessage')[1].reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal(agree,'accept:v2:linked:'+tg+':25');
  await handle(callback(agree));
  assert.deepEqual(calls.rpc[0],['support_open_invoice',{tg,amount:25}]);
});
test('status comes exclusively from sender-linked private balance; no status leaks in forwards or groups',async()=>{
  const {handle,calls}=harness({rpc:()=>({linked:true,stars:249})});
  await handle(msg('/status',{chat:{id:-100,type:'group'}}));
  await handle(msg('/status',{forward_origin:{}}));
  assert.equal(calls.rpc.length,0);
  await handle(msg('/status 99999'));
  assert.deepEqual(calls.rpc,[['support_bot_status',{tg}]]);
  assert.match(calls.api[0][1].text,/249 ⭐/);
  assert.match(calls.api[0][1].text,/Verified Supporter.*1 ⭐/s);
  const malformed=harness({rpc:()=>({linked:true,stars:'personal-record'})});
  await malformed.handle(msg('/status'));
  assert.doesNotMatch(malformed.calls.api[0][1].text,/personal-record/);
});
test('support without profile link is explicit, off by default, with separate terms and RPC',async()=>{
  const disabled=harness();
  await disabled.handle(msg('/anon 1000'));await disabled.handle(callback('accept:v2:unlinked:'+tg+':1000'));
  assert.equal(disabled.calls.rpc.length,0);
  assert.equal(disabled.calls.api.some(([k])=>k==='sendInvoice'),false);
  const {handle,calls}=harness({enableUnlinked:true});
  await handle(msg('/anon 1000'));
  assert.match(calls.api[0][1].text,/не даёт значков/);assert.match(calls.api[0][1].text,/не переносится в профиль/);
  assert.match(calls.api[0][1].text,/Telegram и оператор/);
  assert.equal(calls.rpc.length,0);
  await handle(callback(calls.api[0][1].reply_markup.inline_keyboard[0][0].callback_data));
  assert.deepEqual(calls.rpc[0],['support_open_anonymous_invoice',{tg,amount:1000}]);
  const sent=calls.api.find(x=>x[0]==='sendInvoice')[1];assert.match(sent.description,/без бонусов/);
  assert.equal(sent.payload,'mw:'+id);assert.equal(sent.prices[0].amount,1000);
  const dbDisabled=harness({enableUnlinked:true,rpc:()=>{throw Object.assign(new Error('disabled'),{code:'MW006'});}});
  await dbDisabled.handle(callback('accept:v2:unlinked:'+tg+':1'));
  assert.equal(dbDisabled.calls.api.some(([k])=>k==='sendInvoice'),false);
});
test('an explicit committed null receipt does not create false profile totals in polling notifications',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mw-unlinked-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const texts=[],q=await makeQueue(root,{rpc:async()=>null,notify:async(_tg,text)=>texts.push(text)});
  const rec={kind:'payment',id:111,charge:'fake-anon-charge',invoice:id,tg,amount:7};
  await q.enqueue(rec);await q.drain();
  assert.match(texts[0],/без привязки/);assert.doesNotMatch(texts[0],/null/);
  assert.deepEqual(await readdir(join(root,'pending')),[]);
  await assert.rejects(settle(rec,async()=>undefined),/Unconfirmed settlement/);
});

test('Russian space-grouped whole Stars are normalized; ambiguous decimals/separators rejected',async()=>{
  for(const [text,expected] of [['1 000',1000],['1\u00a0000',1000],['1\u202f000',1000],['2 147 483 647',2147483647],['1',1]]){
    assert.equal(parseAmount(text),expected);
    const {handle,calls}=harness();
    await handle(msg('/donate '+text));
    const button=calls.api[0][1].reply_markup.inline_keyboard[0][0];
    assert.equal(button.callback_data,'accept:v2:linked:'+tg+':'+expected);
    assert.equal(calls.rpc.length,0);
  }
  for(const invalid of ['1,000','1.000','1 00','01 000','1 000\u202f000','1 000,5','2 147 483 648','0','-1','1\t000','1e3'])
    assert.equal(parseAmount(invalid),null,invalid);
});
test('webhook refund operator uses narrow bridge with no polling settings or broad Supabase key',async()=>{
  const {refundMerchantMatches}=await import('./refund.mjs');
  const creds={TELEGRAM_BOT_TOKEN:'5678:fake_'.padEnd(44,'x'),SUPABASE_URL:'https://refund.example.invalid',
    SUPABASE_BRIDGE_SECRET:'b'.repeat(64),SUPABASE_SECRET_KEY:'sb_secret_not_sent'};
  assert.throws(()=>config({...creds,SUPABASE_SECRET_KEY:undefined}),/SUPABASE_SECRET_KEY/);
  const c=config(creds,{operator:true});
  assert.equal(c.root,undefined);assert.equal(c.secret,'');assert.equal(c.bridge,creds.SUPABASE_BRIDGE_SECRET);
  assert.throws(()=>config({...creds,SUPABASE_BRIDGE_SECRET:'invalid'},{operator:true}),/SUPABASE_BRIDGE_SECRET/);
  const requests=[];
  const {api,rpc}=clients(c,async(url,opts)=>{
    requests.push({url,opts});
    if(url.endsWith('/getMe'))return Response.json({ok:true,result:{is_bot:true,id:5678,username:'MeowaveTestBot'}});
    if(url.endsWith('/getWebhookInfo'))return Response.json({ok:true,result:{url:'https://deployed-worker.example.invalid/telegram'}});
    return Response.json(true);
  });
  assert.equal(await refundMerchantMatches(c,api,rpc),true);
  assert.equal(requests.some(r=>r.url.endsWith('/getWebhookInfo')),false);
  assert.equal(requests.some(r=>r.url.endsWith('/getUpdates')),false);
  const upstream=requests.at(-1);
  assert.equal(upstream.url,creds.SUPABASE_URL+'/functions/v1/meowave-stars-bridge');
  assert.equal(upstream.opts.headers.apikey,undefined);assert.equal(upstream.opts.headers.authorization,undefined);
  assert.equal(upstream.opts.headers['x-meowave-bridge-secret'],creds.SUPABASE_BRIDGE_SECRET);
  assert.deepEqual(JSON.parse(upstream.opts.body),{method:'support_is_merchant',args:{bot_id:5678,is_test:false}});
  assert.throws(()=>rpc('support_configure_bot',{}),/Unsupported operator RPC/);
  await assert.rejects(inspectIdentity(c,api),/Webhook already configured/);
  const legacy=config({...creds,SUPABASE_BRIDGE_SECRET:undefined},{operator:true});
  assert.equal(legacy.secret,'sb_secret_not_sent');assert.equal(legacy.bridge,'');
});
test('test operator must use explicit independent test bridge credentials and origin',()=>{
  const live={TELEGRAM_BOT_TOKEN:'5678:fake_'.padEnd(44,'x'),SUPABASE_URL:'https://refund.example.invalid',SUPABASE_BRIDGE_SECRET:'b'.repeat(64)};
  const stage={...live,TELEGRAM_TEST_ENV:'1',TEST_TELEGRAM_BOT_TOKEN:'9012:fake_'.padEnd(44,'y'),TEST_SUPABASE_URL:'https://stage.example.invalid'};
  assert.throws(()=>config(stage,{operator:true}),/TEST_SUPABASE_BRIDGE_SECRET|TEST_SUPABASE_SECRET_KEY/);
  assert.throws(()=>config({...stage,TEST_SUPABASE_BRIDGE_SECRET:live.SUPABASE_BRIDGE_SECRET},{operator:true}),/separate bridge/);
  const c=config({...stage,TEST_SUPABASE_BRIDGE_SECRET:'a'.repeat(64)},{operator:true});
  assert.equal(c.test,true);assert.equal(c.botId,'9012');assert.equal(c.origin,stage.TEST_SUPABASE_URL);
});
test('provider refund committed but ledger unavailable: repeat inspection syncs without another refund',async()=>{
  const {operatorRefund}=await import('./refund.mjs');
  const charge='recovery-charge',source={type:'user',transaction_type:'invoice_payment',user:{id:tg},invoice_payload:'mw:'+id};
  let refunded=false,refundCalls=0,broken=true;
  const api=async(method)=>{
    if(method==='getStarTransactions')return {transactions:[{id:charge,amount:7,source},
      ...(refunded?[{id:charge,amount:7,receiver:source}]:[])]};
    if(method==='refundStarPayment'){refundCalls++;refunded=true;return true;}
    assert.fail('Unexpected provider call');
  };
  const rpc=async(method,args)=>{
    assert.equal(method,'support_record_refund');assert.equal(args.charge,charge);
    if(broken) throw Error('offline');return null;
  };
  const opts={api,rpc,charge,payer:tg,apply:true,merchantMatches:async()=>true,confirm:async()=>true};
  await assert.rejects(operatorRefund(opts),/Telegram confirmed the refund/);
  assert.equal(refundCalls,1);
  broken=false;
  const resumed=await operatorRefund({...opts,confirm:async({refunded})=>refunded===true});
  assert.equal(resumed.state,'already-refunded-synced');assert.equal(refundCalls,1);
});
