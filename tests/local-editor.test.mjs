/* node --test tests/local-editor.test.mjs (Node 22.18+). No media, HTTP or
 * lyrics from recordings. All tokens in these fixtures are synthetic. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {parseLrc,formatLrc,songOffsetKey,readOffset,writeOffset,clearOffset} from "../src/ts/editor/local-editor.ts";
const tr={a:"ТЕСТ / Unit",t:"Sample #2"};
const mk=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
test("synthetic plain, CRLF, metadata, multiple stamps, millisecond offsets, empty timestamped rows",()=>{
 assert.deepEqual(parseLrc(null),{synced:false,lines:[]});
 assert.deepEqual(parseLrc(" [ar:demo]\r\n A01\r\n A02  "),{synced:false,lines:[{text:"A01"},{text:"A02"}]});
 const result=parseLrc("[00:01.5][00:03:125] ROW\n[00:00.90]\nUNTIMED\n[offset:+250]");
 assert.deepEqual(result,{synced:true,lines:[{text:"UNTIMED"},{at:.65,text:""},{at:1.25,text:"ROW"},{at:2.875,text:"ROW"}]});
 assert.equal(formatLrc(result),"UNTIMED\n[00:00.65] \n[00:01.25] ROW\n[00:02.88] ROW");
 assert.equal(parseLrc("[00:00.10] X\n[offset:1000]").lines[0].at,0);
 assert.equal(parseLrc("[00:00.10] X\n[offset:-125]").lines[0].at,.225);
 assert.equal(formatLrc({lines:[{at:59.999,text:"TEST"}]}),"[01:00.00] TEST");
});
test("1000 deterministic chronological centisecond labels round-trip",()=>{
 const lines=Array.from({length:1000},(_,i)=>({at:i*.01,text:"row "+i}));
 const copy=parseLrc(formatLrc({lines}));
 assert.equal(copy.lines.length,lines.length);
 for(let i=0;i<lines.length;i++){assert.equal(copy.lines[i].text,lines[i].text);assert.ok(Math.abs(copy.lines[i].at-lines[i].at)<1e-10);}
});
test("existing persistent track/song/global keys preserved; clear a track not the global",()=>{
 assert.equal(songOffsetKey(tr),"song:тест_unit::sample_2");assert.equal(songOffsetKey({a:"",t:"x"}),"");
 const s=mk();
 writeOffset(s,tr,"A",.37,true);assert.equal(readOffset(s,tr,"A"),.4);
 writeOffset(s,tr,"A",-.62);assert.equal(s.getItem("mw.lyoff.A"),"-0.6");
 assert.equal(readOffset(s,tr,"A"),-.6);assert.equal(readOffset(s,tr,"B"),-.6);
 s.setItem("mw.lyoff.A","1.5");assert.equal(readOffset(s,tr,"A"),1.5);
 s.setItem("mw.lyoff.A","bogus");assert.equal(readOffset(s,tr,"A"),-.6);
 clearOffset(s,tr,"A");assert.equal(readOffset(s,tr,"A"),.4);assert.equal(readOffset(s,{mode:"empty"},"A"),0);
});
test("storage errors and invalid seconds cannot derail playback",()=>{
 const s={getItem(){throw Error()},removeItem(){throw Error()},setItem(){throw Error()}};
 assert.equal(readOffset(s,tr,"id"),0);writeOffset(s,tr,"id",NaN);writeOffset(s,tr,"id",2);clearOffset(s,tr,"id");
});
