import {mkdir, open, link, unlink, rename, readdir, readFile, lstat, chmod} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {settle} from './bot.mjs';

// No cursor file: getUpdates acknowledges a batch only when called with a
// higher offset. Before that happens, all receipts in the batch are durable.
// The spool survives brief DB outages, worker restarts and redelivery. Use a
// private persistent directory, one worker per dedicated bot.
export async function makeQueue(root, {rpc, notify, warn = () => {}, now = Date.now}) {
  const syncDir = async dir => { const f = await open(dir,'r'); try { await f.sync(); } finally { await f.close(); } };
  const pending = join(root,'pending'), review = join(root,'review'), retry = new Map();
  for (const dir of [root, pending, review]) {
    await mkdir(dir,{recursive:true, mode:0o700});
    if (!(await lstat(dir)).isDirectory()) throw new Error('Spool location must be a private directory');
    await chmod(dir,0o700);
  }
  async function enqueue(receipt) {
    if (!Number.isSafeInteger(receipt.id) || receipt.id < 0) throw new Error('Invalid update ID');
    const dest = join(pending, receipt.id+'.json');
    const tmp = join(pending,'.stage-'+randomUUID());
    const f = await open(tmp,'wx',0o600);
    try { await f.writeFile(JSON.stringify(receipt)); await f.sync(); }
    finally { await f.close(); }
    try { await link(tmp,dest); }
    catch (e) { if(e.code !== 'EEXIST') throw e; }
    finally { await unlink(tmp); }
    await syncDir(pending);
  }
  async function drain() {
    // Limit each pass; unresolved receipts are retried independently and do
    // not block the poller or unrelated payments.
    const files = (await readdir(pending)).filter(n=>/^\d+\.json$/.test(n)).sort((a,b)=>parseInt(a)-parseInt(b));
    let count = 0;
    for (const name of files) {
      if ((retry.get(name)?.until||0)>now()) continue;
      if (count++>=50) break;
      const path=join(pending,name);
      let receipt;
      try {
        receipt=JSON.parse(await readFile(path,'utf8'));
        if (receipt.kind==='review') throw Object.assign(new Error('Unrecognized provider receipt'),{code:'MWMAL'});
        const total = await settle(receipt,rpc);
        await unlink(path); await syncDir(pending); retry.delete(name);
        if (receipt.kind==='payment') {
          // A refund tombstone can arrive before the paid update. State the
          // net figure, never claim a tier unless the DB awarded it.
          try { await notify(receipt.tg,total===null?'Квитанция поддержки без привязки обработана. Значки и накопительная сумма профиля не изменились. Помощь с оплатой: /paysupport.':'Квитанция обработана. Суммарная поддержка после возвратов: '+total+' ⭐. Открой профиль Meowave или /status, чтобы увидеть свой статус.'); }
          catch (e) { warn('receipt committed; notification unavailable', e); }
        }
      } catch (e) {
        // Only explicit permanent financial conflicts move to manual review.
        // Auth errors/maintenance/timeouts are retryable, never acknowledged
        // as a settlement. A directory admin can resolve & requeue a conflict.
        if (['MW001','MW002','MW003','MWMAL','23505'].includes(e?.code) || e instanceof SyntaxError) {
          await rename(path,join(review,name)); await syncDir(review); await syncDir(pending);
          retry.delete(name); warn('receipt needs manual review (file '+name+')',e);
        } else {
          const n=(retry.get(name)?.n||0)+1;
          retry.set(name,{n,until:now()+Math.min(60000,1000*2**Math.min(n-1,6))});
          if(n===1 || n%60===0) warn('receipt awaiting retry (file '+name+')',e);
        }
      }
    }
  }
  return {enqueue,drain};
}
