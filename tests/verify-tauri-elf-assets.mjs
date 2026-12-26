/** Offline audit for a Tauri ELF64 little-endian shared library's embedded
 * asset map, as emitted by the current Tauri/NDK build. Node >=20, no npm deps.
 * Usage: node verify-tauri-elf-assets.mjs LIB.so DIST REPORT.json [decoded-index.html]
 * Supports ELF64 arm64 or x86_64 RELA relative relocations and PT_LOAD mapping.
 * A different linker/packed relocations/map layout may make entries unresolved:
 * that is a verification failure, NOT proof an asset is missing or different.
 * Only a successfully decompressed and byte-compared entry proves identity.
 * Never run the APK or fetch media/network. index.html may be reserialized by
 * Tauri's HTML parser; report it as different and verify its actual DOM/CSP
 * separately, do not silently treat it as byte-identical.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const [lib,root,report,indexOut]=process.argv.slice(2);
assert.ok(lib&&root&&report,'LIB.so DIST REPORT.json required');
const b=fs.readFileSync(lib);const N=(v)=>{const n=Number(v);assert.ok(Number.isSafeInteger(n));return n;};
const U=(i)=>N(b.readBigUInt64LE(i));
assert.ok(b.subarray(0,4).equals(Buffer.from([0x7f,0x45,0x4c,0x46]))&&b[4]===2&&b[5]===1,'Expect ELF64 little endian');
const machine=b.readUInt16LE(18);const type={183:1027,62:8}[machine];assert.ok(type,'Unsupported ELF machine '+machine);
const phoff=U(32),shoff=U(40),phes=b.readUInt16LE(54),phn=b.readUInt16LE(56),shes=b.readUInt16LE(58),shn=b.readUInt16LE(60);
const loads=[];for(let i=0;i<phn;i++){const p=phoff+i*phes;if(b.readUInt32LE(p)===1)loads.push({off:U(p+8),addr:U(p+16),size:U(p+32)});}
const toFile=(a,n=1)=>{const l=loads.find(l=>a>=l.addr&&a+n<=l.addr+l.size);return l?l.off+a-l.addr:-1;};
const toAddr=(f,n=1)=>{const l=loads.find(l=>f>=l.off&&f+n<=l.off+l.size);return l?l.addr+f-l.off:-1;};
const rels=new Map(),adds=new Map();let relaSections=0;
for(let i=0;i<shn;i++){const s=shoff+i*shes;if(b.readUInt32LE(s+4)!==4)continue;const off=U(s+24),size=U(s+32),entry=U(s+56)||24;assert.equal(entry,24,'Unexpected RELA entry size');relaSections++;
 for(let x=off;x+24<=off+size;x+=entry){const a=U(x),info=b.readBigUInt64LE(x+8),add=N(b.readBigInt64LE(x+16));if(Number(info&0xffffffffn)!==type||add<0)continue;rels.set(a,add);if(!adds.has(add))adds.set(add,[]);adds.get(add).push(a);}}
assert.ok(relaSections>0&&rels.size>0,'No supported relative relocations; verification unsupported');
const hash=(v)=>crypto.createHash('sha256').update(v).digest('hex');
const rows=[];for(const f of fs.readdirSync(root,{recursive:true}).sort()){const p=path.join(root,f);if(!fs.statSync(p).isFile())continue;const expected=fs.readFileSync(p),key=Buffer.from('/'+String(f).replaceAll(path.sep,'/')),entries=[];
 for(let pos=b.indexOf(key);pos>=0;pos=b.indexOf(key,pos+1)){const keyAddress=toAddr(pos,key.length);if(keyAddress<0)continue;
  for(const entryAddress of adds.get(keyAddress)??[]){const e=toFile(entryAddress,32);if(e<0)continue;const len=U(e+8),size=U(e+24);if(len!==key.length||size<=0||size>128*1024*1024)continue;
   const ptr=rels.get(entryAddress+16)??U(e+16);const at=toFile(ptr,size);if(at<0)continue;const bytes=b.subarray(at,at+size);let data,encoding;
   if(bytes.equals(expected)){data=bytes;encoding='raw';}else try{data=zlib.brotliDecompressSync(bytes,{maxOutputLength:Math.max(expected.length*2+4096,1<<20)});encoding='brotli';}catch{continue;}
   const match=data.equals(expected);entries.push({offset:at,encoded_size:size,decoded_size:data.length,encoding,sha256:hash(data),match});
   if(!match&&f==='index.html'&&indexOut)fs.writeFileSync(indexOut,data);
  }
 }
 rows.push({path:f,expected_sha256:hash(expected),expected_size:expected.length,entries,match:entries.some(e=>e.match)});
}
const decoded=rows.filter(r=>r.entries.length).length,matched=rows.filter(r=>r.match).length;
const result={machine:machine===183?'arm64':'x86_64',format:'ELF64 little endian RELA, Tauri embedded asset map',total:rows.length,decoded,matched,differences:rows.filter(r=>!r.match).map(r=>({path:r.path,decoded:r.entries.length>0,entries:r.entries})),rows};
fs.writeFileSync(report,JSON.stringify(result,null,2));console.log(JSON.stringify({machine:result.machine,total:rows.length,decoded,matched,differences:result.differences},null,2));
if(decoded!==rows.length||rows.some(r=>!r.match&&r.path!=='index.html'))process.exitCode=1;
