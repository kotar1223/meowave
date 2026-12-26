/** Run: node --experimental-strip-types --test tests/messenger-session.test.mjs */
import assert from "node:assert/strict";
import {test} from "node:test";
import {MessengerSession} from "../src/ts/messenger-session.ts";
test("drafts never cross accounts or logout, including rapid re-login with same identity",()=>{
 const s=new MessengerSession();s.enter("a");const stamp=s.stamp("a");
 s.set("a","dm:b","first");s.set("a","room:b","second");s.enter("a");
 assert.equal(s.get("a","dm:b"),"first");assert.equal(s.get("b","dm:b"),"");
 s.enter("");s.enter("a");assert.equal(s.get("a","dm:b"),"");assert.ok(!s.valid("a",stamp));
});
test("bounded memory, empty/anonymous invalid, no empty drafts retained",()=>{
 const s=new MessengerSession();s.set("","dm:a","ignored");assert.equal(s.size,0);
 s.enter("a");for(let i=0;i<70;i++)s.set("a","dm:"+i,"x".repeat(3000));
 assert.equal(s.size,64);assert.equal(s.get("a","dm:0"),"");assert.equal(s.get("a","dm:69").length,2000);
 s.set("a","dm:69","");assert.equal(s.size,63);assert.equal(s.get("a","dm:69"),"");
});
