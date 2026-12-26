/* Bundle the strict TS module offline with the project's already installed
 * browser build tools, then exercise the lifecycle without decoding images. */
import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "vite";
import {fileURLToPath} from "node:url";
const path=fileURLToPath(new URL("../src/ts/local-art-cache.ts",import.meta.url));
const built=await build({configFile:false,logLevel:"silent",build:{ssr:path,write:false,minify:false,target:"es2022"}});
const code=built.output.find(o=>o.type==="chunk").code;
const {attachLocalArt,CACHE_LIMITS}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const wait=async(f)=>{for(let i=0;i<100;i++){if(f())return;await new Promise(r=>setTimeout(r,5));}assert.fail("timer timeout");};
test("two workers; stale result revoked; live result ephemeral; dispose also revokes",async()=>{
 const present=new Set(),pending=[],revoked=[],changed=[];
 const cache=attachLocalArt({present:t=>present.has(t),changed:xs=>changed.push(...xs),revoke:u=>revoked.push(u),read:file=>new Promise(r=>pending.push({file,r}))});
 const tracks=Array.from({length:3},(_,id)=>({s:"local",id,blob:new Blob([String(id)])}));
 tracks.forEach(t=>{present.add(t);cache.offer(t);cache.offer(t);});
 await wait(()=>pending.length===2);assert.equal(CACHE_LIMITS.inFlight,2);assert.equal(tracks[0].art,undefined);
 present.delete(tracks[0]);cache.remove(tracks[0]);pending[0].r("blob:discarded-test");
 await wait(()=>pending.length===3);assert.ok(revoked.includes("blob:discarded-test"));assert.equal(cache.get(tracks[0]),null);
 pending[1].r("blob:live-test");await wait(()=>cache.get(tracks[1])==="blob:live-test");await wait(()=>changed.length>0);
 assert.equal(JSON.stringify(tracks).includes("blob:"),false);
 cache.dispose();pending[2].r("blob:late-test");await wait(()=>revoked.includes("blob:late-test"));
 assert.ok(revoked.includes("blob:live-test"));assert.equal(cache.get(tracks[1]),null);
});
