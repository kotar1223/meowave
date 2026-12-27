import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,timingSafeEqual} from 'node:crypto';
import {createBridge} from './index.ts';
const SECRET='b'.repeat(64), HASH=createHash('sha256').update(SECRET).digest('hex');
const env={MEOWAVE_STARS_BRIDGE_SHA256:HASH,MEOWAVE_STARS_BOT_ID:'5678',MEOWAVE_STARS_IS_TEST:'0',
  SUPABASE_URL:'https://test-db.example.invalid',SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_secret_testfake'}),
  SUPABASE_SERVICE_ROLE_KEY:'sb_secret_unused'};
const pin={bot_id:5678,is_test:false}, tg=12345,invoice='12345678-1234-1234-1234-123456789abc',charge='charge-test';
const link='a'.repeat(48);
const path='https://edge.example.invalid/functions/v1/meowave-stars-bridge';
function setup(config=env, responses={}){
  const calls=[];
  const handle=createBridge(k=>config[k],async(url,opt)=>{
    const method=url.split('/').pop(),args=JSON.parse(opt.body);
    calls.push({url,opt,method,args});
    assert.ok(url.startsWith(config.SUPABASE_URL+'/rest/v1/rpc/'));
    assert.equal(opt.redirect,'error');
    let value={support_is_merchant:true,support_link_telegram:true,support_open_invoice:invoice,
      support_check_invoice:true,support_open_anonymous_invoice:invoice,support_bot_status:{linked:true,stars:7},support_record_payment:7,support_record_refund:null}[method];
    if(Object.hasOwn(responses,method)) value=responses[method];
    if(value instanceof Response)return value;
    return Response.json(value);
  });
  const call=(method,args,opts={})=>handle(new Request(opts.path||path,{method:opts.httpMethod||'POST',headers:{
    'content-type':'application/json','x-meowave-bridge-secret':opts.secret??SECRET,...opts.headers},
    ...(!opts.httpMethod||opts.httpMethod==='POST'?{body:opts.body??JSON.stringify({method,args})}:{})}));
  return {calls,handle,call};
}
test('missing/wrong secret, route, HTTP verb: nothing goes to privileged database',async()=>{
  const {calls,call}=setup();
  assert.equal((await call('support_is_merchant',pin,{secret:'f'.repeat(64)})).status,404);
  assert.equal((await call('support_is_merchant',pin,{secret:''})).status,404);
  assert.equal((await call('support_is_merchant',pin,{httpMethod:'GET'})).status,404);
  assert.equal((await call('support_is_merchant',pin,{path:path+'?secret=ignored'})).status,404);
  assert.equal((await call('support_is_merchant',pin,{path:path+'/anything'})).status,404);
  assert.equal(calls.length,0);
});
test('body bound and JSON grammar enforced before RPC',async()=>{
  const {call,calls}=setup();
  assert.equal((await call('support_is_merchant',pin,{body:'{'})).status,400);
  assert.equal((await call('support_is_merchant',pin,{body:'x'.repeat(4097)})).status,413);
  assert.equal((await call('support_is_merchant',pin,{headers:{'content-length':'90000'}})).status,413);
  assert.equal((await call('support_is_merchant',pin,{headers:{'content-type':'text/plain'}})).status,415);
  assert.equal((await call('support_is_merchant',pin,{body:'[1]'})).status,400);
  assert.equal(calls.length,0);
});
test('exact RPC allowlist and exact argument keys reject admin or malformed data',async()=>{
  const {call,calls}=setup();
  for(const [name,args] of [
    ['support_configure_bot',pin],['support_has_beta',{}],['support_my_status',{}],['exec_sql',{}],['toString',{}],
    ['../support_record_payment',{}],['support_open_invoice',{tg,amount:0}],['support_open_invoice',{tg,amount:1.5}],
    ['support_open_invoice',{tg,amount:'1'}],['support_open_invoice',{tg,amount:2147483648}],
    ['support_open_invoice',{tg:-1,amount:1}],['support_link_telegram',{token:'garbage',tg}],
    ['support_record_payment',{invoice:'wrong',tg,amount:1,charge}],
    ['support_record_refund',{charge:'a'.repeat(513)}],
    ['support_record_refund',{charge:'a\u0000b'}],['support_record_refund',{charge,bonus:1000}],
    ['support_check_invoice',{invoice,tg,amount:1,checkout:''}]
  ]) assert.equal((await call(name,args)).status,400,name);
  assert.equal((await call('support_is_merchant',pin,{body:JSON.stringify({method:'support_is_merchant',args:pin,table:'profiles'})})).status,400);
  assert.equal(calls.length,0);
});
test('merchant check verifies exact pinned bot and mode for both probe and mutations',async()=>{
  const {call,calls}=setup();
  assert.equal(await (await call('support_is_merchant',{...pin,bot_id:1})).json(),false);
  assert.equal(await (await call('support_is_merchant',{...pin,is_test:true})).json(),false);
  assert.equal(calls.length,0);
  assert.equal(await (await call('support_is_merchant',pin)).json(),true);
  assert.equal(calls.length,1);
  const mismatch=setup(env,{support_is_merchant:false});
  assert.equal((await mismatch.call('support_record_payment',{invoice,tg,amount:1,charge})).status,409);
  assert.deepEqual(mismatch.calls.map(x=>x.method),['support_is_merchant']);
});
test('all eight allowed RPCs yield only validated scalars, using server credential and fixed pin',async()=>{
  const {call,calls}=setup();
  for(const [method,args,expected] of [
    ['support_is_merchant',pin,true],
    ['support_link_telegram',{token:link,tg},true],
    ['support_open_invoice',{tg,amount:1},invoice],
    ['support_open_anonymous_invoice',{tg,amount:1},invoice],
    ['support_bot_status',{tg},{linked:true,stars:7}],
    ['support_check_invoice',{invoice,tg,amount:1,checkout:'query'},true],
    ['support_record_payment',{invoice,tg,amount:1,charge},7],
    ['support_record_refund',{charge},null],
  ]){
    const r=await call(method,args); assert.equal(r.status,200);assert.deepEqual(await r.json(),expected);
  }
  for(const x of calls){
    assert.equal(x.opt.headers.apikey,'sb_secret_testfake');
    assert.equal(x.opt.headers.authorization,undefined);
    assert.equal(x.opt.headers['x-meowave-bridge-secret'],undefined);
    if(x.method==='support_is_merchant')assert.deepEqual(x.args,pin);
  }
  assert.equal(calls.length,15);
  const legacy=setup({...env,SUPABASE_SECRET_KEYS:undefined,SUPABASE_SERVICE_ROLE_KEY:'eyJabc.def.ghi'});
  assert.equal((await legacy.call('support_is_merchant',pin)).status,200);
  assert.equal(legacy.calls[0].opt.headers.authorization,'Bearer eyJabc.def.ghi');
});
test('unexpected returned data and errors cannot leak raw database details',async()=>{
  const unexpected=setup(env,{support_record_payment:{private:'secret-DB-data'}});
  const bad=await unexpected.call('support_record_payment',{invoice,tg,amount:1,charge});
  assert.equal(bad.status,503);assert.deepEqual(await bad.json(),{code:'UPSTREAM'});
  const conflict=setup(env,{support_open_invoice:Response.json({code:'MW004',message:'private data'},{status:400})});
  const err=await conflict.call('support_open_invoice',{tg,amount:1});
  assert.equal(err.status,409);assert.deepEqual(await err.json(),{code:'MW004'});
  const missing=setup({...env,MEOWAVE_STARS_BRIDGE_SHA256:''});
  assert.equal((await missing.call('support_is_merchant',pin)).status,404);
  assert.equal(missing.calls.length,0);
});
test('Worker /ready probes the exact Edge bridge with no service-role key',async t=>{
  const {default:worker}=await import('../../../scripts/support-bot/cloudflare/worker.mjs');
  const subtle=crypto.subtle, added=typeof subtle.timingSafeEqual!=='function';
  if(added)Object.defineProperty(subtle,'timingSafeEqual',{configurable:true,value:(a,b)=>timingSafeEqual(Buffer.from(a),Buffer.from(b))});
  t.after(()=>{if(added)delete subtle.timingSafeEqual;});
  const {handle,calls}=setup();
  t.mock.method(globalThis,'fetch',(url,opt)=>{
    assert.equal(url,env.SUPABASE_URL+'/functions/v1/meowave-stars-bridge');
    assert.equal(opt.headers.apikey,undefined);
    assert.equal(opt.headers.authorization,undefined);
    return handle(new Request(url,opt));
  });
  const wenv={TELEGRAM_BOT_TOKEN:'5678:fake_'.padEnd(44,'x'),TELEGRAM_WEBHOOK_SECRET:'webhook-secret'.padEnd(64,'x'),
    SUPABASE_URL:env.SUPABASE_URL,SUPABASE_BRIDGE_SECRET:SECRET,PAYMENTS_ENABLED:'false'};
  const r=await worker.fetch(new Request('https://worker.invalid/ready',{method:'POST',headers:{
    'x-meowave-bridge-secret':SECRET}}),wenv);
  assert.equal(r.status,200);
  assert.deepEqual(calls.map(x=>[x.method,x.args]),[['support_is_merchant',pin]]);
});

test('unlinked receipt null and owner-disabled MW006 are typed; status never leaks extra fields',async()=>{
  const paid=setup(env,{support_record_payment:null});
  const r=await paid.call('support_record_payment',{invoice,tg,amount:1,charge});
  assert.equal(r.status,200);assert.equal(await r.json(),null);
  const disabled=setup(env,{support_open_anonymous_invoice:Response.json({code:'MW006',message:'private data'},{status:400})});
  const no=await disabled.call('support_open_anonymous_invoice',{tg,amount:1});
  assert.equal(no.status,409);assert.deepEqual(await no.json(),{code:'MW006'});
  const extra=setup(env,{support_bot_status:{linked:true,stars:7,privateUserId:'hidden'}});
  const safe=await extra.call('support_bot_status',{tg});
  assert.equal(safe.status,503);assert.deepEqual(await safe.json(),{code:'UPSTREAM'});
  const malformed=setup(env,{support_bot_status:{linked:false,stars:999}});
  assert.equal((await malformed.call('support_bot_status',{tg})).status,503);
});
