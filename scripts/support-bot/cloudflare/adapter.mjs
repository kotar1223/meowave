import {makeHandler,settle} from '../bot.mjs';

// Dependency-free Cloudflare module Worker. No state in an isolate; trusted
// webhook delivery + transactional Supabase receipt idempotence replace polling.
const MAX_BODY=128*1024;
const TOKEN=/^\d{1,20}:[A-Za-z0-9_-]{20,}$/;
const SECRET=/^[A-Za-z0-9_-]{32,256}$/;
const USERNAME=/^[A-Za-z0-9_]{5,32}$/;
const OFF='Поддержка Meowave через Telegram Stars готовится к запуску. Сейчас платежи не принимаются. Базовые функции бесплатны. Уровни накопительной поддержки: 100 ⭐ — Supporter, 250 — Verified Supporter, 500 — Supporter Plus, 1000 — Patron и закрытая бета.';
const respond=(status=200,text='')=>new Response(text,{status,headers:{
  'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'
}});
const statusUpdate=()=>respond(503,'temporarily unavailable');
const validId=n=>Number.isSafeInteger(n)&&n>0;
const validCharge=s=>typeof s==='string'&&s.length>0&&s.length<=512;
const validUuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s);
const ownInvoice=s=>typeof s==='string'&&s.startsWith('mw:');

async function tokenMatches(received,expected){
  if(typeof expected!=='string'||!SECRET.test(expected)||typeof received!=='string'||!SECRET.test(received)) return false;
  const encoder=new TextEncoder();
  const [a,b]=await Promise.all([received,expected].map(s=>crypto.subtle.digest('SHA-256',encoder.encode(s))));
  return crypto.subtle.timingSafeEqual(a,b); // Workers' native constant-time comparison, fixed-size digests
}
async function boundedJSON(msg,limit=MAX_BODY){
  const length=msg.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)) throw new RangeError();
  if(!msg.body) throw new SyntaxError();
  const reader=msg.body.getReader(), chunks=[];
  let size=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();throw new RangeError();}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const all=new Uint8Array(size);
  let offset=0;
  for(const part of chunks){all.set(part,offset);offset+=part.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
}
function configuration(env){
  if(env.TELEGRAM_TEST_ENV&&env.TELEGRAM_TEST_ENV!=='0'&&env.TELEGRAM_TEST_ENV!=='1') return null;
  const test=env.TELEGRAM_TEST_ENV==='1',prefix=test?'TEST_':'';
  const token=env[prefix+'TELEGRAM_BOT_TOKEN'];
  if(typeof token!=='string'||!TOKEN.test(token)) return null;
  const botId=Number(token.split(':')[0]);
  if(!validId(botId)) return null;
  const webhook=env[prefix+'TELEGRAM_WEBHOOK_SECRET'];
  if(!SECRET.test(webhook||'')) return null;
  // Staging is never allowed to use the live bot, webhook or database.
  if(test&&(token===env.TELEGRAM_BOT_TOKEN||webhook===env.TELEGRAM_WEBHOOK_SECRET)) return null;
  let database=null;
  try{
    const url=new URL(env[prefix+'SUPABASE_URL']);
    const bridge=env[prefix+'SUPABASE_BRIDGE_SECRET'];
    if(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash&&
       typeof bridge==='string'&&/^[a-f0-9]{64}$/.test(bridge)&&bridge!==webhook&&
       !(test&&env.SUPABASE_URL&&new URL(env.SUPABASE_URL).origin===url.origin)&&
       !(test&&bridge===env.SUPABASE_BRIDGE_SECRET)){
      database={origin:url.origin,bridge};
    }
  } catch { /* missing/invalid DB: stay in maintenance */ }
  const suppliedName=env.BOT_USERNAME||'';
  const username=USERNAME.test(suppliedName)?suppliedName:'';
  const contact=/^@[A-Za-z0-9_]{5,32}$/.test(env.SUPPORT_CONTACT||'')&&env.SUPPORT_CONTACT.toLowerCase()!=='@'+username.toLowerCase()?env.SUPPORT_CONTACT:'';
  const enabled=env.PAYMENTS_ENABLED==='true'&&!!database&&!!username&&!!contact&&
    contact.toLowerCase()!=='@'+username.toLowerCase();
  return {token,botId,webhook,test,database,username,contact,enabled,enableUnlinked:env.UNLINKED_DONATIONS_ENABLED==='true'};
}
function transport(c){
  async function call(url,headers,payload,ms,telegram){
    // No redirects, retries, or raw exception reporting on secret-bearing API calls.
    try{
      const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',...headers},
        body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(ms)});
      // The narrow bridge always responds with JSON (including committed null).
      // An empty 204 is not confirmation of a financial write.
      const data=await boundedJSON(response);
      if(!response.ok||(telegram&&data?.ok!==true)) throw Object.assign(new Error('upstream rejected'),{
        code:!telegram&&/^[A-Z0-9]{5,9}$/.test(data?.code)?data.code:'UPSTREAM'
      });
      return telegram?data.result:data;
    } catch(e) {throw Object.assign(new Error('upstream unavailable'),{code:/^[A-Z0-9]{5,9}$/.test(e?.code)?e.code:'IO'});}
  }
  const api=(method,payload={},ms=4000)=>call('https://api.telegram.org/bot'+c.token+'/'+
    (c.test?'test/':'')+method,{},payload,ms,true);
  const rpc=(method,payload={},ms=4000)=>{
    if(!c.database) throw new Error('database unavailable');
    const {origin,bridge}=c.database;
    return call(origin+'/functions/v1/meowave-stars-bridge',{'x-meowave-bridge-secret':bridge},{method,args:payload},ms,false);
  };
  return {api,rpc};
}
const merchant=(c,rpc,ms=2000)=>rpc('support_is_merchant',{bot_id:c.botId,is_test:c.test},ms);
const privateMessage=m=>m?.chat?.type==='private'&&validId(m?.from?.id)&&m.chat.id===m.from.id&&
   m.from.is_bot!==true&&!m.forward_origin&&!m.forward_date&&!m.forward_from&&!m.via_bot;
const say=(api,id,text)=>api('sendMessage',{chat_id:id,text},4000);
async function maintenance(u,c,api){
  if(u.pre_checkout_query){
    const id=u.pre_checkout_query.id;
    if(typeof id!=='string'||!id||id.length>512) return;
    await api('answerPreCheckoutQuery',{pre_checkout_query_id:id,ok:false,error_message:'Оплата временно недоступна.'},3000);
    return;
  }
  if(u.callback_query){
    const id=u.callback_query.id;
    if(typeof id==='string'&&id&&id.length<=512)
      await api('answerCallbackQuery',{callback_query_id:id,text:'Оплата пока недоступна.',show_alert:true},3000);
    return;
  }
  const m=u.message;
  if(!privateMessage(m)||typeof m.text!=='string') return;
  const cmd=/^\/(start|donate|terms|paysupport|help|support|status|anon)(?:@(\w+))?(?:\s|$)/i.exec(m.text.trim());
  if(!cmd||(c.username&&cmd[2]&&cmd[2].toLowerCase()!==c.username.toLowerCase())) return;
  const action=cmd[1].toLowerCase();
  const contact=c.contact?' Вопросы об оплате и возврате: '+c.contact+'.':' Контакт оператора пока недоступен в боте.';
  let reply;
  if(action==='paysupport'||action==='support') reply=(c.contact?
    'Поддержка по оплате и возвратам: '+c.contact+'. Не отправляй пароли, коды или ссылки привязки.':
    'Контакт оператора пока недоступен в боте. Платежи не принимаются; сохрани квитанцию Telegram, если уже платил.');
  else if(action==='status') reply='Сейчас бот не может показать накопительную поддержку. Проверь её в профиле Meowave или попробуй позже. Отключение новых платежей само по себе не меняет накопленную сумму. Если уже платил, сохрани квитанцию Telegram.'+contact;
  else if(action==='terms') reply='Сейчас платежи не принимаются. Поддержка Meowave добровольная и разовая, без подписки. Базовые функции бесплатны. Для ранее оплаченных операций сохрани квитанцию Telegram.'+contact;
  else reply=OFF+contact;
  await say(api,m.from.id,reply);
}
async function processUpdate(u,c){
  const {api,rpc}=transport(c);
  const m=u.message;
  // Settlement remains ON for correctly pinned merchants even during maintenance,
  // because already-authorized payments and late refunds must not be discarded.
  if(m?.successful_payment||m?.refunded_payment){
    const p=m.successful_payment||m.refunded_payment;
    if(p.currency!=='XTR'||!ownInvoice(p.invoice_payload)) return respond();
    if((await merchant(c,rpc,4000))!==true) return statusUpdate();
    let settled=false;
    const handler=makeHandler({api,rpc,supportContact:c.contact,username:c.username,
      enqueue:async receipt=>{
        if(receipt.kind==='review'||!validCharge(receipt.charge)) throw new Error('receipt requires reconciliation');
        // settle() accepts only a validated linked total or an explicit JSON
        // null from the bridge for an unlinked receipt/refund.
        await settle(receipt,(method,args)=>rpc(method,args,6000));
        settled=true;
      }
    });
    // 2xx strictly after the financial RPC commits. No best-effort or waitUntil
    // settlement: Telegram retries non-2xx, the DB deduplicates by charge id.
    await handler(u);
    return settled?respond():statusUpdate();
  }
  if(u.pre_checkout_query){
    const q=u.pre_checkout_query;
    if(typeof q.id!=='string'||!q.id||q.id.length>512) return respond();
    let ok=false;
    const invoice=ownInvoice(q.invoice_payload)?q.invoice_payload.slice(3):null;
    if(c.enabled&&q.currency==='XTR'&&validUuid(invoice)&&validId(q.from?.id)&&q.from.is_bot!==true&&
       Number.isInteger(q.total_amount)&&q.total_amount>0&&q.total_amount<=2147483647){
      try{
        if(await merchant(c,rpc,1800)===true)
          ok=(await rpc('support_check_invoice',{invoice,tg:q.from.id,amount:q.total_amount,checkout:q.id},2500))===true;
      } catch {/* deny within Telegram's pre-checkout deadline */}
    }
    await api('answerPreCheckoutQuery',{pre_checkout_query_id:q.id,ok,
      ...(!ok?{error_message:'Оплата недоступна или счёт устарел. Попробуй позже.'}:{})},3200);
    return respond();
  }
  let ready=false;
  if(c.enabled){
    try{ready=(await merchant(c,rpc))===true;}catch{}
  }
  if(!ready){await maintenance(u,c,api);return respond();}
  // Shared command/terms logic. Only this verified-ready branch may open
  // invoices or exchange a one-time application link for a Telegram identity.
  const handler=makeHandler({api,rpc,supportContact:c.contact,username:c.username,enableUnlinked:c.enableUnlinked,
    enqueue:async()=>{throw new Error('unexpected financial update');}});
  await handler(u);
  return respond();
}
export default {
  async fetch(request,env){
    try{
      const url=new URL(request.url);
      if(url.pathname==='/health'&&!url.search&&request.method==='GET') return respond(200,'ok');
      // Authenticated read-only operator readiness, independent of the payment
      // switch. It neither consumes a link nor creates/reserves/pays an invoice.
      if(url.pathname==='/ready'&&!url.search&&request.method==='POST'){
        const config=configuration(env);
        if(!config?.database||!await tokenMatches(request.headers.get('x-meowave-bridge-secret'),config.database.bridge))return respond(404);
        const {rpc}=transport(config);
        return (await merchant(config,rpc,4000))===true?respond(200,'ok'):statusUpdate();
      }
      if(url.pathname!=='/telegram'||url.search||request.method!=='POST') return respond(404);
      const c=configuration(env);
      // Unauthenticated calls are indistinguishable from an absent path,
      // never parsed and never sent to any upstream.
      if(!c||!await tokenMatches(request.headers.get('x-telegram-bot-api-secret-token'),c.webhook)) return respond(404);
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||'')) return respond(415);
      let update;
      try{update=await boundedJSON(request);}catch(e){return respond(e instanceof RangeError?413:400);}
      if(!update||typeof update!=='object'||Array.isArray(update)||!Number.isSafeInteger(update.update_id)||update.update_id<0)
        return respond(400);
      return await processUpdate(update,c);
    } catch {
      // Do not log request/response bodies, Telegram ids or secret-bearing URL
      // strings/errors. 503 prompts Telegram to retry any uncommitted receipt.
      return statusUpdate();
    }
  }
};
