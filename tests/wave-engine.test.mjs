/* node --test tests/wave-engine.test.mjs
   Pure synthetic metadata, not media/API/account data. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptyWaveFeedback, normalizeWaveSettings, planMeowave, readWaveFeedback,
  readWaveSettings, recordWaveFeedback, resolveWaveDispatch, sameRecording,
  serializeWaveFeedback, serializeWaveSettings, trackKey,
} from "../src/ts/wave-engine.ts";

const source = (id, access = "local", extra = {}) => ({ id, access, available: true, enabled: true, ...extra });
const tr = (id, artist = "Studio " + id, extra = {}) => ({
  id, source: "local", title: "Test " + id, artist, duration: 180, ready: true, ...extra,
});
const cfg = (settings = {}) => normalizeWaveSettings(settings);
const plan = (candidates, input = {}) => planMeowave({
  settings: cfg(), sources: [source("local")], candidates, count: 25,
  now: 1_000_000_000, sessionSeed: "fixture", ...input,
});
const ids = result => result.tracks.map(t => t.id);
const event = (id, kind, track, extra = {}) => ({ id, kind, track, at: 1_000_000_000, ...extra });

test("settings persist mode, source inclusion, discovery, diversity and seeds without enabling omitted services", () => {
  const init = cfg({ version: 99, mode: "service", serviceSource: "radio", sources: [],
    discovery: 128, diversity: -9, seeds: {artists:[" Studio " , "Studio"],genres:["test"],tracks:["abc"]} });
  const result = readWaveSettings(serializeWaveSettings(init));
  assert.deepEqual(result, {...init, version: 1});
  assert.equal(result.mode,"service");
  assert.deepEqual(result.sources,[]);
  assert.equal(result.discovery,100);
  assert.equal(result.diversity,0);
  assert.deepEqual(result.seeds.artists,["Studio"]);
  assert.deepEqual(readWaveSettings("{bad").sources,["local"]);
  assert.equal(readWaveSettings('{"mode":"nonsense"}').mode,"meowave");
});

test("service radio mode only permits explicit authorized official radio, never silently falls back", () => {
  const sources = [
    source("local"), source("metadata","metadata-only",{officialRadio:true}),
    source("old","unavailable",{officialRadio:true}), source("music","authorized-playback"),
    source("radio","authorized-playback",{officialRadio:true}),
    source("offline","authorized-playback",{officialRadio:true,available:false}),
  ];
  for (const id of ["local","metadata","old","music","offline"])
    assert.deepEqual(resolveWaveDispatch(cfg({mode:"service",serviceSource:id}),sources),
      {kind:"unavailable",reason:"service-unavailable"});
  assert.deepEqual(resolveWaveDispatch(cfg({mode:"service"}),sources),
    {kind:"unavailable",reason:"service-not-selected"});
  assert.deepEqual(resolveWaveDispatch(cfg({mode:"service",serviceSource:"radio"}),sources),
    {kind:"service",source:"radio"});
  assert.equal(plan([tr("local-file")],{settings:cfg({mode:"service",serviceSource:"radio"})}).reason,"service-mode");
});

test("local works offline with offline selected connector, but no implicit local fallback if excluded", () => {
  const sources = [source("local"), source("offline","authorized-playback",{available:false}),
    source("metadata","metadata-only"), source("off","local",{enabled:false})];
  const candidates = [tr("local-file"),tr("remote","X",{source:"offline"}),
    tr("metadata-file","X",{source:"metadata"}), tr("off-file","X",{source:"off"})];
  const result = plan(candidates,{
    sources,settings:cfg({sources:["local","metadata","offline","off"]}),
  });
  assert.deepEqual(ids(result),["local-file"]);
  assert.equal(result.filtered.unavailable,3);
  assert.equal(plan(candidates,{sources,settings:cfg({sources:["metadata","offline"]})}).reason,"no-playable-sources");
  assert.equal(plan(candidates,{sources,settings:cfg({sources:[]})}).reason,"no-sources-selected");
});

test("a conflicting duplicate capability declaration fails closed", () => {
  const sources=[source("local"),source("local","metadata-only")];
  assert.equal(plan([tr("a")],{sources}).reason,"no-playable-sources");
});

test("deduplicate exact copies across eligible sources, preferring actual local copy", () => {
  const local=tr("l","Synthetic Studio",{title:"Original piece",isrc:"USABC2500001"});
  const remote=tr("r","Synthetic Studio",{source:"official",title:"Original piece",isrc:"USABC2500001"});
  const version=tr("v","Synthetic Studio",{source:"official",title:"Original piece (live)",isrc:"USABC2500002"});
  const result=plan([remote,version,local],{sources:[source("local"),source("official","authorized-playback")],
    settings:cfg({sources:["local","official"],seeds:{tracks:[trackKey(remote)]}})});
  assert.equal(result.filtered.duplicate,1);
  assert.deepEqual(new Set(ids(result)),new Set(["l","v"]));
  assert.equal(sameRecording(local,remote),true);
  assert.equal(sameRecording(local,version),false);
});

test("metadata matching is conservative and preserves distinct versions / unknown artists / unknown duration", () => {
  const a=tr("a","Électrø",{title:"Sample Test",duration:120});
  const b=tr("b","Electrø",{title:"sample-test",duration:122});
  const c=tr("c","Electrø",{title:"Sample Test",duration:180});
  const d=tr("d","Electrø",{title:"Sample Test (remix)",duration:120});
  const e=tr("e","",{title:"Sample Test",duration:120});
  const f=tr("f","",{title:"Sample Test",duration:120});
  const g=tr("g","Electrø",{title:"Sample Test",duration:0});
  assert.equal(sameRecording(a,b),true);
  for (const x of [c,d,e,f,g]) assert.equal(sameRecording(a,x),false);
  assert.equal(sameRecording(e,f),false);
  assert.equal(plan([a,b,c,d,e,f,g]).tracks.length,6);
});

test("current/queued/seen references suppress both same track and identified duplicate; exhaustion is explicit", () => {
  const a=tr("a","Artist",{isrc:"AAABC2600001"});
  const clone=tr("b","Another display artist",{source:"official",isrc:"AAABC2600001"});
  const c=tr("c");
  const input={settings:cfg({sources:["local","official"]}),sources:[source("local"),source("official","authorized-playback")]};
  assert.deepEqual(ids(plan([a,clone,c],{...input,current:a})),["c"]);
  assert.equal(plan([a,clone,c],{...input,seen:[a,c]}).reason,"exhausted");
  assert.equal(plan([]).reason,"no-eligible-tracks");
  assert.deepEqual(ids(plan([a,clone,c],{...input,current:a,seen:[c]})),[]);
});

test("metadata-only favorite signals affect ranking but can never appear in play queue", () => {
  const fav=tr("m","Requested Artist",{source:"metadata",title:"Metadata"});
  const other=tr("a","Different Artist");
  const similar=tr("z","Requested Artist");
  const result=plan([fav,other,similar],{
    sources:[source("local"),source("metadata","metadata-only")], settings:cfg({sources:["metadata","local"]}),
    favoriteMetadata:[fav], count:1,sessionSeed:"fixture",
  });
  assert.deepEqual(ids(result),["z"]);
  assert.equal(result.filtered.unavailable,1);
});

test("familiar-discovery slider changes priority; deterministic same seed and fixture", () => {
  const known=tr("k","Familiar",{favorite:true}), novel=tr("n","Unheard");
  let feedback=emptyWaveFeedback();
  feedback=recordWaveFeedback(feedback,event("1","started",known));
  feedback=recordWaveFeedback(feedback,event("2","finished",known,{seconds:179}));
  const familiar=plan([novel,known],{settings:cfg({discovery:0}),feedback,count:1});
  const discover=plan([novel,known],{settings:cfg({discovery:100}),feedback,count:1});
  assert.deepEqual(ids(familiar),["k"]);
  assert.deepEqual(ids(discover),["n"]);
  assert.deepEqual(plan([known,novel],{feedback}),plan([novel,known],{feedback}));
});

test("artist, genre and exact track seeds are explicit preferences", () => {
  const a=tr("a","Other"),b=tr("b","Selected Artist",{genres:["Soft Electronic"]}),c=tr("c","Third");
  assert.equal(ids(plan([a,b,c],{settings:cfg({seeds:{artists:["SELECTED artist"]}}),count:1}))[0],"b");
  assert.equal(ids(plan([a,b,c],{settings:cfg({seeds:{genres:["soft electronic"]}}),count:1}))[0],"b");
  assert.equal(ids(plan([a,b,c],{settings:cfg({seeds:{tracks:[trackKey(c)]}}),count:1}))[0],"c");
  assert.equal(plan([a,b,c],{settings:cfg({seeds:{genres:["unlabeled unknown"]}})}).tracks.length,3);
});

test("respect real feedback, ignore errors and duplicate events, dislike only this recording, not its artist", () => {
  const bad=tr("bad","One artist"), good=tr("good","One artist"),other=tr("other","Other");
  let st=emptyWaveFeedback();
  st=recordWaveFeedback(st,event("s","started",bad));
  const once=st;
  assert.equal(recordWaveFeedback(st,event("s","started",bad)),once);
  assert.equal(recordWaveFeedback(st,event("e","error",bad)),once);
  st=recordWaveFeedback(st,event("f early","finished",bad,{seconds:31}));
  assert.equal(st.tracks[trackKey(bad)].completions,0);
  st=recordWaveFeedback(st,event("skip","skip",bad,{seconds:8}));
  st=recordWaveFeedback(st,event("play good","started",good));
  st=recordWaveFeedback(st,event("good","finished",good,{seconds:180}));
  st=recordWaveFeedback(st,event("like","like",good));
  assert.equal(st.tracks[trackKey(bad)].shortSkips,1);
  assert.equal(st.tracks[trackKey(good)].completions,1);
  st=recordWaveFeedback(st,event("dislike bad","dislike",bad));
  assert.ok(ids(plan([bad,good,other],{feedback:st})).includes("good"));
  assert.ok(!ids(plan([bad,good,other],{feedback:st})).includes("bad"));
  st=recordWaveFeedback(st,event("clear","clear-dislike",bad));
  assert.ok(ids(plan([bad,good,other],{feedback:st})).includes("bad"));
  assert.deepEqual(readWaveFeedback(serializeWaveFeedback(st)),st);
});

test("artist/source diversity spreads available candidates instead of discarding leftovers", () => {
  const candidates=[tr("a1","A"),tr("a2","A"),tr("a3","A"),tr("a4","A"),
    tr("b1","B",{source:"official"}),tr("c1","C",{source:"official"})];
  const input={sources:[source("local"),source("official","authorized-playback")],
    settings:cfg({sources:["local","official"],diversity:100}),count:4};
  const result=plan(candidates,input);
  assert.equal(result.tracks.length,4);
  assert.ok(result.tracks.some(t=>t.source==="official"));
  assert.ok(new Set(result.tracks.slice(0,3).map(t=>t.artist)).size>=2);
  assert.equal(plan(candidates,{...input,count:25}).tracks.length,candidates.length);
});

test("invalid and unready candidates never enter the plan; prior-session cooldown is soft", () => {
  const a=tr("a"), bad=tr("", "Bad"), wait=tr("wait","Unknown",{ready:false});
  const r=plan([a,bad,wait],{recentlyPlayed:[a]});
  assert.deepEqual(ids(r),["a"]);
  assert.equal(r.filtered.invalid,1);
  assert.equal(r.filtered.unavailable,1);
  assert.equal(r.reason,"partial");
});

test("hard disliked recording follows actual equivalent copies even if original source is unavailable", () => {
  const origin=tr("origin","Original artist",{isrc:"USABC2500003"});
  const copy=tr("copy","Different supplied artist",{source:"official",isrc:origin.isrc});
  const distinct=tr("distinct","Original artist",{source:"official"});
  const input={sources:[source("local"),source("official","authorized-playback")],settings:cfg({sources:["official"]})};
  let st=recordWaveFeedback(emptyWaveFeedback(),event("no","dislike",origin));
  st=readWaveFeedback(serializeWaveFeedback(st));
  assert.deepEqual(ids(plan([copy,distinct],{...input,feedback:st})),["distinct"]);
  st=recordWaveFeedback(st,event("undo","clear-dislike",origin));
  assert.deepEqual(new Set(ids(plan([copy,distinct],{...input,feedback:st}))),new Set(["copy","distinct"]));
});

test("cross-source recent copies share cooldown and malformed nulls are skipped", () => {
  const seen=tr("seen","Artist",{source:"official",title:"Same piece",isrc:"USABC2500004"});
  const copy=tr("copy","Artist",{title:"Same piece",isrc:seen.isrc});
  const other=tr("other","New artist");
  const result=plan([copy,null,other,undefined],{recentlyPlayed:[null,seen],settings:cfg({discovery:100}),count:1});
  assert.deepEqual(ids(result),["other"]);
  assert.equal(result.filtered.invalid,2);
});

test("personal mixes rank saved taste with strict separation of sound and metadata", async () => {
  const {makePersonalCollections}=await import("../src/ts/wave-engine.ts");
  const now=100*86400000;
  const localFavorite=tr("fav","Studio A",{favorite:true,title:"One"});
  const remoteDuplicate=tr("dup","Studio A",{source:"saved",title:"One",duration:181,favorite:true,ready:false});
  const metadata=tr("m","Studio B",{source:"saved",favorite:true,ready:true});
  const old=tr("old","Studio B",{lastSelected:now-8*86400000});
  const hidden=tr("hidden","Studio B",{disliked:true});
  const match=tr("match","Studio A");
  const unfamiliar=tr("fresh","Studio D");
  const unavailable=tr("gone","Studio E",{ready:false});
  const records=[localFavorite,remoteDuplicate,metadata,old,hidden,match,unfamiliar,unavailable];
  const sources=[source("local"),source("saved","metadata-only")];
  const feedback=emptyWaveFeedback();
  const a=makePersonalCollections(records,sources,feedback,now);
  const b=makePersonalCollections(records,sources,feedback,now);
  assert.deepEqual(a,b);
  const repeat=a.find(x=>x.id==="repeat");
  assert.deepEqual(repeat.playable.map(x=>x.id),["fav"]);
  assert.deepEqual(repeat.metadata.map(x=>x.id),["m"]);
  assert.deepEqual(a.find(x=>x.id==="rediscover").playable.map(x=>x.id),["old"]);
  assert.ok(a.find(x=>x.id==="taste").playable.some(x=>x.id==="match"));
  const discover=a.find(x=>x.id==="discover");
  assert.ok(discover.playable.some(x=>x.id==="fresh"));
  assert.ok(discover.metadata.some(x=>x.id==="gone"));
  for(const mix of a){
    const all=[...mix.playable,...mix.metadata];
    assert.ok(!all.some(x=>x.id==="hidden")&&all.length<=24);
    assert.ok(mix.playable.every(x=>x.source==="local"&&x.ready));
    assert.ok(all.every((x,i)=>all.slice(i+1).every(y=>!sameRecording(x,y))));
  }
  assert.deepEqual(makePersonalCollections([],sources,feedback,now),[]);
});
