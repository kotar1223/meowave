import test from "node:test";
import assert from "node:assert/strict";
import {build} from "vite";
import {fileURLToPath} from "node:url";
const path=fileURLToPath(new URL("../src/ts/recent-history.ts",import.meta.url));
const built=await build({configFile:false,logLevel:"silent",build:{ssr:path,write:false,minify:false,target:"es2022"}});
const code=built.output.find(o=>o.type==="chunk").code;
const {localHistoryOverview,recentLocalReplay}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const now=1_800_000_000_000,day=86_400_000;
const filter={range:"all",query:"",localOnly:false};
const entry=(id,s,days,t="Track",a="Artist",al="Album")=>({at:now-days*day,tr:{id,s,t,a,al,mode:s==="local"?"local":"remote"}});
test("last distinct timestamp, bounded entries, no state mutation",()=>{
 const items=[entry("x","local",6),entry("x","local",1),entry("x","ym",2),
  {tr:null,at:now},{at:"now",tr:{mode:"empty",id:"bad",s:"local"}},
  ...Array.from({length:60},(_,i)=>entry("other"+i,"local",20+i))];
 const before=JSON.stringify(items);
 const all=localHistoryOverview(items,filter,now);
 assert.equal(all.total,50);
 assert.equal(all.results[0].at,now-day);
 assert.deepEqual(all.results.slice(0,2).map(h=>h.tr.s),["local","ym"]);
 assert.equal(JSON.stringify(items),before);
});
test("rolling day boundaries, case-insensitive multiword title-artist-album matching",()=>{
 const items=[entry("a","local",7,"Ночная Волна","МЯУ","Night"),
  entry("b","local",7.01,"Morning","Meow","Night"),
  entry("c","ym",30,"Night","Mяу","Cover"),
  entry("d","local",31,"Sleep","—"),
  entry("e","local",2,"Ｎｉｇｈｔ","мяу","Night")];
 const week=localHistoryOverview(items,{...filter,range:7},now);
 assert.equal(week.rangeCount,2);assert.equal(week.artistCredits,1);assert.equal(week.localCount,2);
 const month=localHistoryOverview(items,{...filter,range:30},now);
 assert.equal(month.rangeCount,4);
 const q=localHistoryOverview(items,{...filter,query:"  МЯУ night ",localOnly:true},now);
 assert.deepEqual(q.results.map(x=>x.tr.id),["e","a"]);assert.equal(q.rangeCount,5);
});
test("does not claim unknown metadata, accepts source-specific numeric identity",()=>{
 const a=entry("same","local",1,"Title","—"),b=entry("same","ym",3,"Title","-"),
 c=entry(0,"local",2,"Title",""),d={at:now,tr:{mode:"empty",id:"x",s:"local"}};
 const result=localHistoryOverview([a,b,c,d],filter,now);
 assert.equal(result.rangeCount,3);assert.equal(result.artistCredits,0);
});
test("local replay resolves only canonical, usable library tracks in filtered order",()=>{
 const history=[entry("a","local",1),entry("remote","ym",2),entry("b","local",3),entry("gone","local",4),entry("blocked","local",5),entry("a","local",6)];
 const localA={id:"a",s:"local",mode:"local",blob:{}},localB={id:"b",s:"local",mode:"local",path:"example.wav"};
 const library=[localB,{id:"remote",s:"ym"},localA,{id:"blocked",s:"local"},{id:"gone",s:"ym"}];
 const replay=recentLocalReplay(history,library,t=>t.id!=="blocked");
 assert.equal(replay.length,2);assert.equal(replay[0],localA);assert.equal(replay[1],localB);
});

test("all retains valid legacy tracks with unknown date, rolling range does not invent a date",()=>{
 const unknown={at:"legacy",tr:{id:"old",s:"local",t:"Keep me"}};
 const future=entry("future","local",-1);
 const items=[unknown,future,entry("normal","ym",3)];
 assert.deepEqual(localHistoryOverview(items,filter,now).results.map(h=>h.tr.id),["future","normal","old"]);
 assert.deepEqual(localHistoryOverview(items,{...filter,range:7},now).results.map(h=>h.tr.id),["future","normal"]);
});
