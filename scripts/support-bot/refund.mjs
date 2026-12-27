// Operator-only: no Telegram chat command, no exposed HTTP route. Read-only
// unless --apply AND a human confirms an exact, matched incoming transaction.
import {createInterface} from 'node:readline/promises';
import {resolve} from 'node:path'; import {pathToFileURL} from 'node:url';
import {config,clients,inspectIdentity} from './main.mjs';
const invoiceTag=/^mw:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function inspectCharge(api, charge, payer) {
  if(typeof charge!=='string' || !charge.trim() || charge.length>2048 ||
     !Number.isSafeInteger(payer) || payer<1) throw new Error('Invalid receipt reference.');
  let original=null,refunded=false;
  // Look at both directions. Telegram reuses the incoming ID for a refund.
  // Never infer a refund solely from a matching charge ID on an outgoing gift.
  for(let offset=0;offset<100000;offset+=100) {
    const {transactions:rows}=await api('getStarTransactions',{offset,limit:100});
    if(!Array.isArray(rows)) throw new Error('Transaction history unavailable.');
    for(const row of rows) {
      if(row.id!==charge) continue;
      const incoming=row.source; const outgoing=row.receiver;
      if(incoming?.type==='user' && incoming.transaction_type==='invoice_payment' && incoming.user?.id===payer &&
        invoiceTag.test(incoming.invoice_payload||'') && Number.isSafeInteger(row.amount) && row.amount>0)
        original={amount:row.amount};
      if(outgoing?.type==='user' && outgoing.transaction_type==='invoice_payment' && outgoing.user?.id===payer) refunded=true;
    }
    if(rows.length<100) return {original,refunded};
  }
  throw new Error('Transaction history exceeds inspection window. Reconcile manually.');
}

export async function operatorRefund({api,rpc,charge,payer,apply=false,confirm=async()=>false,merchantMatches=async()=>false}) {
  const {original,refunded}=await inspectCharge(api,charge,payer);
  if(!original) throw new Error('No matching Meowave invoice for that exact user/receipt. No funds moved.');
  if(!apply || !await confirm({amount:original.amount,refunded}))
    return {state:refunded?'already-refunded':'preview',amount:original.amount};
  // Read only: a typo must neither register a new merchant nor touch a
  // different ledger. Never initiate a provider refund before this check.
  if(await merchantMatches()!==true) throw new Error('Ledger not bound to this Telegram bot and environment. No funds moved.');
  if(refunded) {
    await rpc('support_record_refund',{charge}); return {state:'already-refunded-synced',amount:original.amount};
  }
  // Deliberately never retry an uncertain financial mutation. Ask the operator
  // to verify both directions in getStarTransactions and local ledger first.
  try {
    if(await api('refundStarPayment',{user_id:payer,telegram_payment_charge_id:charge})!==true)
      throw new Error('No authoritative confirmation.');
  } catch {throw new Error('Refund was not confirmed. Inspect transaction history before any retry.');}
  try { await rpc('support_record_refund',{charge}); }
  catch {throw new Error('Telegram confirmed the refund; local ledger sync is pending. Do not send a second refund.');}
  return {state:'refunded',amount:original.amount};
}
export async function refundMerchantMatches(c,api,rpc){
  const {bot_id,is_test}=await inspectIdentity(c,api,{polling:false});
  return (await rpc('support_is_merchant',{bot_id,is_test}))===true;
}
async function run(){
 const args=process.argv.slice(2);
 if(args.length>1 || (args[0] && args[0]!=='--apply')) throw new Error('Use refund.mjs [--apply].');
 if(!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Use a private interactive terminal.');
 const c=config(process.env,{operator:true}),{api,rpc}=clients(c);
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try {
   const payer=Number(await rl.question('Telegram user ID: ')),charge=(await rl.question('Telegram charge ID: ')).trim();
   const result=await operatorRefund({api,rpc,payer,charge,apply:args[0]==='--apply',merchantMatches:()=>refundMerchantMatches(c,api,rpc),confirm:async data=>{
     const action=data.refunded?'SYNC':'REFUND';
     console.log('Mode:',c.test?'TEST':'LIVE',data.refunded?'Already returned; sync ledger only.':'Full refund to original buyer.', 'Stars:',data.amount,'User:',payer);
     return (await rl.question('Type '+action+' '+data.amount+' to continue: '))===action+' '+data.amount;
   }});
   console.log('Result:',result.state,'Stars:',result.amount);
 } finally {rl.close();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) run().catch(e=>{console.error(e.message);process.exitCode=1;});
