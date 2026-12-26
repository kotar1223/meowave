import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { MessengerSession } from "../src/ts/messenger-session.ts";

const chat = readFileSync(new URL("../src/ts/chat.ts", import.meta.url), "utf8");
const messenger = readFileSync(new URL("../src/ts/messenger.ts", import.meta.url), "utf8");
function section(src, from, to) {
 const a=src.indexOf(from), b=src.indexOf(to,a+1);
 assert.ok(a>=0&&b>a, from);
 return src.slice(a,b);
}
function setup(overrides={}) {
 const toasts=[], updates=[], files=new Map(), downloads=[];
 const db={
  storage:{from:()=>({
   async upload(path,data){files.set(path,data);return{}},
   async download(path){downloads.push(path);return files.has(path)?{data:files.get(path)}:{error:new Error("not available")}},
  })},
  from:()=>({update(fields){updates.push(fields);return this},eq(){return this},select(){return this},async single(){return {data:{id:5,ciphertext:"current"}}}}),
 };
 let account="11111111-1111-1111-1111-111111111111";
 const inbox=new MessengerSession();
 inbox.enter(account);
 const scope={
  inbox,
  crypto:globalThis.crypto,Blob,URL,btoa,atob,Uint8Array,
  t:(x)=>x, toast:(x)=>toasts.push(x), msMe:()=>account, sb:db,
  msErr:(x)=>x.message, msPaintLog(){}, msPaintList(){}, msMerge(){},
  msClean:(p)=>p, msUids:()=>[account], msPlainFields:(x)=>({body:x.text}),
  msSeal:async()=>({body:"🔒",image:null,ciphertext:"new sealed body",e2e:{}}),
  msSend:async()=>({data:{id:5,ciphertext:"current"}}),
  msEnsurePeers:async()=>{}, msConvNew:()=>({kind:"dm"}), msLoadThreads:async()=>{},
  window:{}, MS:{pend:0,last:new Map(),threads:[],conv:{root:{isConnected:true},kind:"dm",peer:"friend",pending:[],pay:new Map()}},
  ...overrides,
 };
 const src=[
  section(messenger,"async function msPost(","async function msSubmit("),
  section(messenger,"async function msEditSend(","const msUids"),
  section(chat,"async function postTo(","/* «Send to a chat»"),
  section(chat,"const BUCKET = ","async function dims("),
  section(chat,"async function storeMedia(","async function load("),
  "Object.assign(globalThis,{postTo,msEditSend,storeMedia,copyMedia,downloadMedia,fitsBucket});",
 ].join("\n");
 runInNewContext(stripTypeScriptTypes(src),scope);
 return {scope,toasts,updates,files,downloads, as:(u)=>{account=u;inbox.enter(u)}};
}
test("open direct chat acknowledges a confirmed send and reports an ordinary failure", async()=>{
 const {scope,toasts}=setup();
 assert.equal(await scope.postTo("friend",{type:"text",text:"hello"}),true);
 assert.equal(scope.MS.last.get("friend").id,5);
 scope.msSend=async()=>({error:new Error("offline")});
 assert.equal(await scope.postTo("friend",{type:"text",text:"offline draft"}),false);
 assert.equal(toasts.at(-1),"offline");
 assert.equal(scope.MS.conv.pending.at(-1)._failed,"offline");
});
test("late result from a previous login cannot repaint the current inbox",async()=>{
 const {scope,toasts,as}=setup();
 let finish;
 scope.msSend=()=>new Promise(resolve=>{finish=resolve});
 const pending=scope.postTo("friend",{type:"text",text:"old session"});
 assert.equal(typeof finish,"function");
 as("");as("11111111-1111-1111-1111-111111111111");
 finish({data:{id:5,ciphertext:"current"}});
 assert.equal(await pending,true);
 assert.equal(scope.MS.last.has("friend"),false);
 assert.equal(scope.MS.threads.length,0);
 assert.equal(toasts.length,0);
});
test("closed direct chat also reports a rejected send",async()=>{
 const {scope,toasts}=setup();
 scope.msSend=async()=>{throw new Error("offline")};
 assert.equal(await scope.postTo("different",{type:"text",text:"draft"}),false);
 assert.equal(toasts.at(-1),"offline");
});
test("successful sealed edit updates sealed fields",async()=>{
 const {scope,updates}=setup();
 await scope.msEditSend({}, {id:5,ciphertext:"previous"}, {type:"text",text:"edited"});
 assert.equal(updates[0].ciphertext,"new sealed body");
 assert.equal(updates[0].body,"🔒");
});
test("forwarded image creates a new, readable attachment for the forwarder",async()=>{
 const {scope,files,downloads,as}=setup();
 const orig=await scope.storeMedia(new Blob([Uint8Array.of(1,2,3)],{type:"image/png"}), {m:"image/png",w:10,h:20});
 assert.equal(files.get(orig.p).size,19);
 as("22222222-2222-2222-2222-222222222222");
 const copy=await scope.copyMedia(orig);
 assert.deepEqual(downloads,[orig.p]);
 assert.notEqual(copy.p,orig.p);
 assert.notEqual(copy.k,orig.k);
 assert.equal(copy.p.split("/")[0],"22222222-2222-2222-2222-222222222222");
 assert.deepEqual(Array.from(new Uint8Array(await (await scope.downloadMedia(copy)).arrayBuffer())),[1,2,3]);
 assert.equal(copy.m,"image/png");
});
test("attachment size includes the AES-GCM tag",()=>{
 const {scope}=setup();
 assert.equal(scope.fitsBucket(10*1024*1024-16),true);
 assert.equal(scope.fitsBucket(10*1024*1024-15),false);
});
