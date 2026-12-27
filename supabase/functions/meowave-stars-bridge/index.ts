// Meowave Stars narrow server-to-server bridge. Deploy verify_jwt=false only
// with this explicit independent 256-bit bearer secret authentication.
// Worker never receives Supabase's powerful service-role credential.
const MAX=4096;
// Deployment substitutes the *hash*, Telegram ID and mode only. No raw bearer
// secret appears in source. Environment bindings are also supported for staging.
const DEPLOY_SECRET_SHA='__BRIDGE_SECRET_SHA256__';
const DEPLOY_BOT_ID='__MEOWAVE_STARS_BOT_ID__';
const DEPLOY_MODE='__MEOWAVE_STARS_IS_TEST__';
const HEX64=/^[a-f0-9]{64}$/;
const HEX48=/^[a-f0-9]{48}$/;
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const validId=n=>Number.isSafeInteger(n)&&n>0;
const amount=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;
const nonEmpty=s=>typeof s==='string'&&s.length>=1&&s.length<=512&&!/[\u0000-\u001f\u007f]/.test(s);
const strRx=(s,r)=>typeof s==='string'&&r.test(s);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const total=x=>(typeof x==='number'&&Number.isSafeInteger(x)&&x>=0)||(typeof x==='string'&&/^\d{1,19}$/.test(x));
const status=x=>exact(x,['linked','stars'])&&typeof x.linked==='boolean'&&total(x.stars)&&(x.linked||BigInt(x.stars)===0n);
const methods=Object.freeze({
  support_is_merchant:{keys:['bot_id','is_test'],valid:a=>validId(a.bot_id)&&typeof a.is_test==='boolean',result:x=>typeof x==='boolean'},
  support_link_telegram:{keys:['token','tg'],valid:a=>strRx(a.token,HEX48)&&validId(a.tg),result:x=>typeof x==='boolean'},
  support_bot_status:{keys:['tg'],valid:a=>validId(a.tg),result:status},
  support_open_anonymous_invoice:{keys:['tg','amount'],valid:a=>validId(a.tg)&&amount(a.amount),result:x=>strRx(x,UUID)},
  support_open_invoice:{keys:['tg','amount'],valid:a=>validId(a.tg)&&amount(a.amount),result:x=>x===null||strRx(x,UUID)},
  support_check_invoice:{keys:['invoice','tg','amount','checkout'],valid:a=>strRx(a.invoice,UUID)&&validId(a.tg)&&amount(a.amount)&&nonEmpty(a.checkout),result:x=>typeof x==='boolean'},
  support_record_payment:{keys:['invoice','tg','amount','charge'],valid:a=>strRx(a.invoice,UUID)&&validId(a.tg)&&amount(a.amount)&&nonEmpty(a.charge),result:x=>x===null||total(x)},
  support_record_refund:{keys:['charge'],valid:a=>nonEmpty(a.charge),result:x=>x===null||total(x)}
});
const reply=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const failure=()=>reply(503,{code:'UPSTREAM'});
async function authenticate(candidate,digest){
  if(!strRx(candidate,HEX64)||!strRx(digest,HEX64))return false;
  const expected=Uint8Array.from(digest.match(/../g),h=>parseInt(h,16));
  const actual=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(candidate)));
  // Verify a native fixed-length HMAC rather than compare secrets with JS ===.
  // Import a fresh random ephemeral comparison key; no secret binding is ever
  // logged or stored in an isolate global. SHA-256 digest stays in Supabase.
  const key=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),
    {name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const tag=await crypto.subtle.sign('HMAC',key,expected);
  return crypto.subtle.verify('HMAC',key,tag,actual);
}

async function readJson(message){
  const length=message.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX))throw new RangeError();
  if(!message.body)throw new SyntaxError();
  const reader=message.body.getReader(),buffer=new Uint8Array(MAX);let used=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(used+value.byteLength>MAX){await reader.cancel();throw new RangeError();}
      buffer.set(value,used);used+=value.byteLength;
    }
  }finally{reader.releaseLock();}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,used)));
}

function settings(get){
  try{
    const botString=get('MEOWAVE_STARS_BOT_ID')||DEPLOY_BOT_ID, mode=get('MEOWAVE_STARS_IS_TEST')||DEPLOY_MODE, digest=get('MEOWAVE_STARS_BRIDGE_SHA256')||DEPLOY_SECRET_SHA;
    const bot=Number(botString),url=new URL(get('SUPABASE_URL'));
    let key;
    try{key=JSON.parse(get('SUPABASE_SECRET_KEYS')||'{}').default;}catch{}
    key=key||get('SUPABASE_SERVICE_ROLE_KEY');
    if(!/^\d+$/.test(botString||'')||!validId(bot)||!['0','1'].includes(mode)||!strRx(digest,HEX64)||
      url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||
      typeof key!=='string'||!(key.startsWith('sb_secret_')||/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)))return null;
    return {bot_id:bot,is_test:mode==='1',digest,origin:url.origin,key};
  }catch{return null;}
}

export function createBridge(get,fetcher=fetch){
  return async request=>{
    try{
      const path=new URL(request.url);
      if(request.method!=='POST'||!['/meowave-stars-bridge','/functions/v1/meowave-stars-bridge'].includes(path.pathname)||path.search)
        return reply(404,{code:'NOT_FOUND'});
      const cfg=settings(get);
      if(!cfg||!await authenticate(request.headers.get('x-meowave-bridge-secret'),cfg.digest))
        return reply(404,{code:'NOT_FOUND'});
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return reply(415,{code:'CONTENT_TYPE'});
      let body;
      try{body=await readJson(request);}catch(e){return reply(e instanceof RangeError?413:400,{code:'BAD_BODY'});}
      if(!exact(body,['method','args'])||typeof body.method!=='string'||!Object.hasOwn(methods,body.method))
        return reply(400,{code:'BAD_METHOD'});
      const method=body.method,args=body.args,rule=methods[method];
      if(!exact(args,rule.keys)||!rule.valid(args))return reply(400,{code:'BAD_ARGS'});
      const pin={bot_id:cfg.bot_id,is_test:cfg.is_test};
      if(method==='support_is_merchant'&&(args.bot_id!==pin.bot_id||args.is_test!==pin.is_test))
        return reply(200,false);
      // Any permitted mutation first verifies that this database is actually
      // bound to the identity selected when deploying the trusted bridge.
      async function rpc(name,payload,ms){
        try{
          const resp=await fetcher(cfg.origin+'/rest/v1/rpc/'+name,{method:'POST',
            headers:{'content-type':'application/json',apikey:cfg.key,
              ...(!cfg.key.startsWith('sb_secret_')?{authorization:'Bearer '+cfg.key}:{})},
            redirect:'error',signal:AbortSignal.timeout(ms),body:JSON.stringify(payload)});
          const result=await readJson(resp);
          if(!resp.ok){
            const code=['MW001','MW002','MW003','MW004','MW005','MW006','23505'].includes(result?.code)?result.code:'UPSTREAM';
            return {error:code};
          }
          // Do not leak an unexpected RPC return shape or user records.
          if(!methods[name].result(result))return {error:'UPSTREAM'};
          return {result};
        }catch{return {error:'UPSTREAM'};}
      }
      const merchant=await rpc('support_is_merchant',pin,900);
      if(merchant.error)return failure();
      if(method==='support_is_merchant')return reply(200,merchant.result===true);
      if(merchant.result!==true)return reply(409,{code:'MW005'});
      const outcome=await rpc(method,args,method==='support_check_invoice'?1000:3500);
      if(outcome.error)return ['MW001','MW002','MW003','MW004','MW005','MW006','23505'].includes(outcome.error)?
        reply(409,{code:outcome.error}):failure();
      return reply(200,outcome.result);
    }catch{return failure();}
  };
}

if(typeof Deno!=='undefined') Deno.serve(createBridge(key=>Deno.env.get(key)));
