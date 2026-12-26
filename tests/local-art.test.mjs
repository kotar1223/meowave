/* node --test tests/local-art.test.mjs (Node 22.18+, Python Pillow + ffmpeg).
 * Generated diagnostic colors and silent samples only. */
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ART_LIMITS,inspectLocalArtwork } from "../src/ts/local-art.ts";
const dir=mkdtempSync(join(tmpdir(),"mw-local-art-"));
after(()=>rmSync(dir,{recursive:true,force:true}));
execFileSync("python",[fileURLToPath(new URL("./local-art-fixtures.py",import.meta.url)),dir]);
const read=async n=>inspectLocalArtwork(new Blob([readFileSync(join(dir,n))]));
test("bounded v2.3/2.4 APIC, FLAC PICTURE, correct signature/dimensions, front preferred",async()=>{
  for(const [name,mime] of [["Diagnostic - Stripes.mp3","image/png"],["Diagnostic - Front.flac","image/jpeg"],["v24.mp3","image/webp"],["prefer-front.mp3","image/jpeg"]]){
    const a=await read(name);assert.ok(a,name);assert.deepEqual([a.mime,a.width,a.height],[mime,320,192]);
  }
});
test("unsupported, missing, truncated, too-large, mismatched and URL picture data is not used",async()=>{
  for(const f of ["plain.mp3","plain.flac","truncated.mp3","flags.mp3","frameflags.mp3","mismatch.mp3","remote.mp3","badwidth.flac","corrupt.flac","huge.png.mp3"]){
    assert.equal(await read(f),null,f);
  }
});
test("large or invalid declared ID3 tag only reads initial ten bytes",async()=>{
  class Measured extends Blob {bytes=0;slice(a,z){this.bytes+=z-a;return super.slice(a,z);}}
  const sync=n=>[n>>21&127,n>>14&127,n>>7&127,n&127];
  const b=new Measured([new Uint8Array([73,68,51,3,0,0,...sync(ART_LIMITS.tag+1)]),new Uint8Array(ART_LIMITS.tag+2)]);
  assert.equal(await inspectLocalArtwork(b),null);assert.equal(b.bytes,10);
});
