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
