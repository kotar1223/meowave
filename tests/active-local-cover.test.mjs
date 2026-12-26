import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachActiveCover} from '../src/ts/active-local-cover.ts';
const turn=()=>new Promise(r=>setTimeout(r,0));
function fixture(){
 const a={s:'local',id:'a',blob:new Blob(['original a'])},b={s:'local',id:'b',blob:new Blob(['original b'])},c={s:'local',id:'c',blob:new Blob(['original c'])};
 const present=new Set([a,b,c]),jobs=[],revoked=[],changes=[];
 const cache=attachActiveCover({present:t=>present.has(t),read:file=>new Promise(resolve=>jobs.push({file,resolve})),changed:t=>changes.push(t.id),revoke:url=>revoked.push(url)});
 return {a,b,c,present,jobs,revoked,changes,cache};
}
test('one inflight, latest selection wins, stale result revoked and no duplicate decode',async()=>{
 const {a,b,c,jobs,revoked,changes,cache}=fixture();
 cache.select(a);await turn();assert.equal(jobs.length,1);
 cache.select(b);cache.select(c);cache.select(c);await turn();assert.equal(jobs.length,1);
 jobs[0].resolve('blob:a');await turn();assert.deepEqual(revoked,['blob:a']);assert.equal(jobs.length,2);assert.equal(jobs[1].file,c.blob);
 jobs[1].resolve('blob:c');await turn();assert.equal(cache.get(c),'blob:c');assert.equal(cache.get(b),null);assert.deepEqual(changes,['c']);
 cache.select(c);await turn();assert.equal(jobs.length,2);cache.select(null);assert.equal(cache.get(c),null);assert.deepEqual(revoked,['blob:a','blob:c']);
});
test('detached result, closed pending decode, invalid/failed art and teardown never leak or retry',async()=>{
 const {a,b,c,present,jobs,revoked,changes,cache}=fixture();
 cache.select(a);await turn();present.delete(a);jobs[0].resolve('blob:a');await turn();assert.deepEqual(revoked,['blob:a']);assert.deepEqual(changes,[]);
 cache.select(b);await turn();cache.select(null);jobs[1].resolve('blob:b');await turn();assert.deepEqual(revoked,['blob:a','blob:b']);
 cache.select(c);await turn();jobs[2].resolve(null);await turn();cache.select(c);await turn();assert.equal(jobs.length,3);assert.equal(cache.get(c),null);
 cache.select({s:'remote',id:'r',blob:new Blob(['r'])});await turn();assert.equal(jobs.length,3);
 present.add(a);cache.select(a);await turn();assert.equal(jobs.length,4);cache.dispose();jobs[3].resolve('blob:late');await turn();assert.deepEqual(revoked,['blob:a','blob:b','blob:late']);assert.deepEqual(changes,[]);
});
