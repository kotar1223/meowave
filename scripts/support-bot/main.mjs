import {setTimeout as wait} from 'node:timers/promises';
import {resolve, join, isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {makeHandler} from './bot.mjs';
import {makeQueue} from './queue.mjs';

export function config(env = process.env, {operator=false}={}) {
  if (env.TELEGRAM_TEST_ENV && !['0','1'].includes(env.TELEGRAM_TEST_ENV)) throw new Error('TELEGRAM_TEST_ENV must be 0 or 1.');
  const test = env.TELEGRAM_TEST_ENV==='1', prefix=test?'TEST_':'';
  const token=env[prefix+'TELEGRAM_BOT_TOKEN']||'';
  // The operator does not consume updates and can use the same narrow bridge.
  // Never send a broad service key when the bridge is selected.
  const bridge=operator?(env[prefix+'SUPABASE_BRIDGE_SECRET']||''):'';
  const secret=bridge?'':(env[prefix+'SUPABASE_SECRET_KEY']||env[prefix+'SUPABASE_SERVICE_ROLE_KEY']||'');
  if (!/^\d{1,20}:[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error('Set '+prefix+'TELEGRAM_BOT_TOKEN.');
  let origin;
  try {
    const u=new URL(env[prefix+'SUPABASE_URL']); if(u.protocol!=='https:' || u.username || u.password ||
      u.pathname!=='/' || u.search || u.hash) throw new Error(); origin=u.origin;
  } catch { throw new Error('Set '+prefix+'SUPABASE_URL to the trusted HTTPS project origin.'); }
  if (bridge) {
    if(!/^[a-f0-9]{64}$/.test(bridge))throw new Error('Set '+prefix+'SUPABASE_BRIDGE_SECRET to the independently generated secret.');
    if(bridge===env[prefix+'TELEGRAM_WEBHOOK_SECRET'])throw new Error('Bridge and webhook authentication must use independent secrets.');
    if (test && bridge===env.SUPABASE_BRIDGE_SECRET) throw new Error('Test and live must use separate bridge credentials.');
  } else if (!(secret.startsWith('sb_secret_') || /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(secret))) {
    throw new Error('Set the server-only '+prefix+'SUPABASE_SECRET_KEY (or matching legacy role key).'+(operator?' Prefer '+prefix+'SUPABASE_BRIDGE_SECRET for a webhook bot.':''));
  }
  if (env.TEST_SUPABASE_URL && env.SUPABASE_URL && new URL(env.TEST_SUPABASE_URL).origin===new URL(env.SUPABASE_URL).origin)
    throw new Error('Test and live must use separate Supabase projects.');
  if (env.TEST_TELEGRAM_BOT_TOKEN && env.TEST_TELEGRAM_BOT_TOKEN===env.TELEGRAM_BOT_TOKEN)
    throw new Error('Test and live must use separate Telegram bots.');
  if (!operator) {
    if (!/^@[A-Za-z0-9_]{5,32}$/.test(env.SUPPORT_CONTACT || '')) throw new Error('Set SUPPORT_CONTACT to the monitored public @operator username.');
    if (!env.SUPPORT_STATE_DIR || !isAbsolute(env.SUPPORT_STATE_DIR)) throw new Error('Set SUPPORT_STATE_DIR to a private, persistent absolute path.');
  }
  const botId=token.split(':')[0];
  const scope=createHash('sha256').update(origin).digest('hex').slice(0,16);
  return {token,secret,bridge,origin,test,botId,contact:operator?undefined:env.SUPPORT_CONTACT,enableUnlinked:env.UNLINKED_DONATIONS_ENABLED==='true',
    root:operator?undefined:join(env.SUPPORT_STATE_DIR, [botId,scope,test?'test':'live'].join('-'))};
}

export function clients(c, fetchImpl=fetch) {
  // Never emit full request URLs: the Telegram API includes a secret in the URL.
  // Never follow redirects with credentials or print API response bodies.
  async function call(url, headers, args, timeout, kind, allowEmpty=false) {
    let resp,result;
    try {
      resp=await fetchImpl(url,{method:'POST',headers:{'content-type':'application/json',...headers},redirect:'error',
        signal:AbortSignal.timeout(timeout),body:JSON.stringify(args)});
      const raw=await resp.text(); if(!raw.length&&!allowEmpty) throw new Error('Empty response'); result=raw.length ? JSON.parse(raw) : null;
    } catch {throw Object.assign(new Error(kind+' request failed'),{code:'IO'});}
    if (!resp.ok || (kind==='telegram' && result?.ok!==true)) throw Object.assign(new Error(kind+' request rejected'),{
      status:resp.status, code:kind==='rpc' && /^[A-Z0-9]{5,9}$/.test(result?.code) ? result.code : kind.toUpperCase(),
      retryAfter:kind==='telegram' ? Number(result?.parameters?.retry_after)||0 : 0});
    return kind==='telegram'?result.result:result;
  }
  const api=(method,args={},timeout=8000)=>call('https://api.telegram.org/bot'+c.token+'/'+(c.test?'test/':'')+method,
    {},args,timeout,'telegram');
  const rpc=(method,args={},timeout=8000)=>{
    if(c.bridge){
      // Only operator refund/status verification is available on this
      // transport. The bridge independently checks allowed operations and the merchant.
      if(method!=='support_is_merchant'&&method!=='support_record_refund') throw new Error('Unsupported operator RPC');
      return call(c.origin+'/functions/v1/meowave-stars-bridge',{'x-meowave-bridge-secret':c.bridge},{method,args},timeout,'rpc');
    }
    const headers={apikey:c.secret,...(!c.secret.startsWith('sb_secret_')?{authorization:'Bearer '+c.secret}:{})};
    return call(c.origin+'/rest/v1/rpc/'+method,headers,args,timeout,'rpc',method==='support_configure_bot');
  };
  return {api,rpc};
}

export async function processBatch(updates, handle) {
  // Authorizations first: Telegram imposes a 10s deadline. Ordinary messages
  // are intentionally in input order (link then /donate, for example).
  await Promise.all(updates.filter(x=>x.pre_checkout_query).map(handle));
  for (const u of updates) if(!u.pre_checkout_query) await handle(u);
  return updates.length ? Math.max(...updates.map(u=>u.update_id))+1 : undefined;
}

export async function inspectIdentity(c, api,{polling=true}={}){
  const me=await api('getMe'), username=me?.username||me?.active_usernames?.[0], id=me?.id;
  if (!me?.is_bot || !/^[A-Za-z0-9_]{5,32}$/.test(username||'') || !Number.isSafeInteger(id) ||
    id<1 || String(id)!==c.botId) throw new Error('Bot identity unavailable or incorrect');
  if (c.contact&&c.contact.toLowerCase()==='@'+username.toLowerCase()) throw new Error('SUPPORT_CONTACT must reach a person, not this bot');
  // Polling and webhook are mutually exclusive. The refund operator uses
  // getMe/history/refund only, never getUpdates, so no competing consumer.
  if(polling){
    const webhook=await api('getWebhookInfo');
    if(!webhook || webhook.url!=='') throw new Error('Webhook already configured or unavailable. Do not run competing consumers.');
  }
  return {username,bot_id:id,is_test:c.test};
}
async function main(){
  const c=config(), {api,rpc}=clients(c);
  const warn=(label,e)=>console.error(new Date().toISOString(),label,'status:',e?.status||'-','code:',e?.code||'-');
  const identity=await inspectIdentity(c,api);
  const queue=await makeQueue(c.root,{rpc,notify:(chat_id,text)=>api('sendMessage',{chat_id,text},4500),warn});
  const handle=makeHandler({api,rpc,enqueue:queue.enqueue,supportContact:c.contact,username:identity.username,enableUnlinked:c.enableUnlinked,warn});
  // The DB pins the identity and sandbox/live mode. A mismatch fails startup
  // before the bot can poll payments or deliver entitlements.
  await rpc('support_configure_bot',identity);
  let stopping=false,offset,failures=0;
  process.once('SIGINT',()=>{stopping=true;});process.once('SIGTERM',()=>{stopping=true;});
  const jobs=(async()=>{while(!stopping) {
    try { await queue.drain(); } catch (e) { warn('spool unavailable',e); }
    if (!stopping) await wait(500);
  }})();
  console.info('Meowave support poller started ('+(c.test?'test':'live')+').');
  try {
    while(!stopping){
      try{
        const updates=await api('getUpdates',{...(offset===undefined?{}:{offset}),timeout:20,limit:10,
          allowed_updates:['message','pre_checkout_query','callback_query']},26000);
        if (!Array.isArray(updates)) throw new Error('Invalid Telegram response');
        const next=await processBatch(updates,handle);
        // An empty successful getUpdates has already acknowledged the previous
        // batch. Forget the offset so the random post-idle update ID is safe.
        offset=next;
        failures=0;
      } catch(e) {
        warn('poll failed; offset not advanced',e);
        if(e.status===401 || e.status===409) throw e;
        await wait(Math.max(Math.min(60000,Math.max(1,e.retryAfter||0)*1000),Math.min(30000,500*2**Math.min(failures++,6))));
      }
    }
  } finally { stopping=true; await jobs; }
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(e=>{console.error('Meowave support bot stopped:',e.message);process.exitCode=1;});
}
