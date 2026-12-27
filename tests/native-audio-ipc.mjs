/* Test the actual TS adapter with a fake Tauri bridge and no audio hardware.
   Run: node --test tests/native-audio-ipc.mjs */
import assert from "node:assert/strict";
import { test } from "node:test";

const handlers = new Map();
globalThis.window = { __TAURI__: { core: { invoke: async (cmd, args) => handlers.get(cmd)?.(args) } } };
const { NativeAudio } = await import("../src/ts/naudio.ts");
const flush = () => new Promise(resolve => setImmediate(resolve));
const opening = async () => {
    const n = new NativeAudio();
    n.src = "fixture-a";
    n.load();
    await flush();
    return n;
};

test("play() rejects IPC failure and restores paused state", async() => {
    const audio = await opening();
    handlers.set("audio_play", () => { throw Error("offline"); });
    await assert.rejects(audio.play(), /offline/);
    assert.equal(audio.paused, true);
    handlers.delete("audio_play");
});

test("seek rejection clears pending state, then real ticks resume", async () => {
    const audio = await opening();
    const seen = [];
    audio.addEventListener("seekerror", e => seen.push(e.detail.message));
    handlers.set("audio_seek", () => { throw Error("seek unavailable"); });
    audio._msg({k:"t",g:audio._gen,p:3,st:"pause",d:30});
    audio.currentTime = 20;
    assert.equal(audio.seeking, true);
    await flush();
    assert.equal(audio.seeking, false);
    assert.equal(audio.currentTime, 3);
    assert.match(seen[0], /seek unavailable/);
    audio._msg({k:"t",g:audio._gen,p:5,st:"pause",d:30});
    assert.equal(audio.currentTime, 5);
    handlers.delete("audio_seek");
});

test("a stale seek rejection does not replace the newer target", async () => {
    const audio = await opening();
    let fail;
    handlers.set("audio_seek", ({t}) => t === 10 ? new Promise((_, no) => { fail = no; }) : undefined);
    audio.currentTime = 10;
    audio.currentTime = 20;
    await flush();
    fail(Error("first target unavailable"));
    await flush();
    assert.equal(audio.seeking, true);
    assert.equal(audio.currentTime, 20);
    audio._msg({k:"seeked",g:audio._gen,t:20});
    assert.equal(audio.seeking, false);
    handlers.delete("audio_seek");
});

test("an unanswered native play command times out without blocking pause", async () => {
    const audio = await opening();
    handlers.set("audio_play", () => new Promise(() => {}));
    await assert.rejects(audio.play(), /timed out/);
    assert.equal(audio.paused, true);
    handlers.delete("audio_play");
    await audio.play();
    assert.equal(audio.paused, false);
});

test("play after native open dispatch rejects if opening the local file fails", async () => {
    let rejectOpen;
    let plays = 0;
    handlers.set("audio_open", () => new Promise((_, no) => { rejectOpen = no; }));
    handlers.set("audio_play", () => { plays++; });
    try {
        const audio = await opening();
        const playing = audio.play();
        rejectOpen(Error("local file missing"));
        await assert.rejects(playing, /local file missing/);
        assert.equal(plays, 0, "must not send play to the previously opened source");
        assert.equal(audio.paused, true);
    } finally { handlers.delete("audio_open"); handlers.delete("audio_play"); }
});

test("pause cancels a pending local play and prevents late audio_play", async () => {
    let resolveOpen;
    let plays = 0;
    handlers.set("audio_open", () => new Promise(ok => { resolveOpen = ok; }));
    handlers.set("audio_play", () => { plays++; });
    try {
        const audio = await opening();
        const playing = audio.play();
        audio.pause();
        resolveOpen();
        await assert.rejects(playing, {name:"AbortError"});
        await flush();
        assert.equal(plays, 0);
        assert.equal(audio.paused, true);
    } finally { handlers.delete("audio_open"); handlers.delete("audio_play"); }
});

test("skip rejects play folded into an open before it is dispatched", async () => {
    const audio = new NativeAudio();
    audio.src = "fixture-a";
    const playing = audio.play();
    audio.src = "fixture-b";
    audio.load();
    await assert.rejects(playing, {name:"AbortError"});
    assert.equal(audio.currentSrc, "fixture-b");
    assert.equal(audio.paused, true);
});

test("late end from before a seek does not advance the new target", async () => {
    const audio = await opening();
    let ends = 0;
    audio.addEventListener("ended", () => { ends++; });
    audio._msg({k:"meta",g:audio._gen,d:100});
    try {
        audio.currentTime = 25;
        await flush();
        audio._msg({k:"ended",g:audio._gen});
        assert.equal(audio.seeking, true);
        assert.equal(audio.ended, false);
        assert.equal(ends, 0);
        audio._msg({k:"seeked",g:audio._gen,t:25});
        assert.equal(audio.currentTime, 25);
        audio._msg({k:"ended",g:audio._gen});
        audio._msg({k:"ended",g:audio._gen});
        assert.equal(ends, 1, "duplicate end signals must not skip the following track");
    } finally { audio._cancelSeek(); }
});

test("an ambiguous play failure issues a newer pause intent", async () => {
    const audio = await opening();
    let playOp = 0, pauseOp = 0;
    // Mock a transport response failure; the engine might have accepted the
    // command anyway, so UI must not leave the audio running on rejection.
    handlers.set("audio_play", ({op}) => { playOp = op; throw Error("lost reply"); });
    handlers.set("audio_pause", ({op}) => { pauseOp = op; });
    try {
        await assert.rejects(audio.play(), /lost reply/);
        await flush();
        assert.equal(audio.paused, true);
        assert.ok(pauseOp > playOp, "corrective pause must supersede the uncertain play");
    } finally { handlers.delete("audio_play"); handlers.delete("audio_pause"); }
});

test("failed source open pauses the prior source, even when play rode in the open", async () => {
    let openOp = 0, pauseOp = 0;
    handlers.set("audio_open", ({op,play}) => { openOp = op; assert.equal(play,true); throw Error("missing local file"); });
    handlers.set("audio_pause", ({op}) => { pauseOp = op; });
    try {
        const audio = new NativeAudio();
        audio.src = "fixture-missing";
        audio.load();
        await assert.rejects(audio.play(), /missing local file/);
        await flush();
        assert.equal(audio.paused,true);
        assert.ok(pauseOp > openOp);
    } finally { handlers.delete("audio_open"); handlers.delete("audio_pause"); }
});

test("switching source resets visual telemetry and ignores late prior-track ticks", async () => {
    const audio = await opening();
    const first = audio._gen;
    audio._msg({k:"t",g:first,st:"play",lv:-4,sp:btoa("\u0006\u0007"),u:10});
    assert.equal(audio.lv,-4);
    assert.equal(audio.spec[0],6);
    audio.src = "fixture-b"; audio.load(); await flush();
    assert.equal(audio.lv,-120);
    assert.equal(audio.underruns,0);
    assert.equal(audio.spec[0],0);
    audio._msg({k:"t",g:first,st:"play",lv:-1,sp:btoa("\u0007"),u:55});
    assert.equal(audio.lv,-120);
    assert.equal(audio.spec[0],0);
    assert.equal(audio.underruns,0);
    audio._msg({k:"t",g:audio._gen,st:"pause",lv:-18,sp:btoa("\u0005"),u:1});
    assert.equal(audio.lv,-18);
    assert.equal(audio.spec[0],5);
    assert.equal(audio.spec[1],0);
    assert.equal(audio.underruns,1);
});
