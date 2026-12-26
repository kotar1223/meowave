/** Independent actual WebCrypto E2E primitive regression test. Invented
 * payload and ephemeral in-memory keys only. No account/contact/network.
 * node e2e-privacy-unit.mjs /path/to/e2e.ts */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
globalThis.fetch=()=>{throw Error('E2E primitives must not contact a network')};
const {MWE2E:e}=await import(pathToFileURL(resolve(process.argv[2])));
assert.ok(e.supported());
const a=await e.newDevice(),b=await e.newDevice(),other=await e.newDevice(),added=await e.newDevice();
const aPriv=await e.importPriv(a.priv),bPriv=await e.importPriv(b.priv),otherPriv=await e.importPriv(other.priv),addedPriv=await e.importPriv(added.priv);
const target=(name,d)=>({slot:name+':'+d.id,pub:e.importPub(d.pub)});
const at=target('synthetic-a',a),bt=target('synthetic-b',b),ct=target('synthetic-new',added);
const targets=await Promise.all([at,bt].map(async t=>({slot:t.slot,pub:await t.pub})));
const message={type:'text',text:'SYNTHETIC-E2E-LOCAL-TEST-MARKER'};
const aad='synthetic-conversation:author-a';
const first=await e.seal(targets,message,aad), second=await e.seal(targets,message,aad);
assert.notEqual(first.ciphertext,second.ciphertext,'randomized seal must vary');
assert.ok(!JSON.stringify(first).includes(message.text),'sealed envelope exposed plaintext');
assert.ok(!Buffer.from(first.ciphertext,'base64').includes(Buffer.from(message.text)),'ciphertext includes text marker');
assert.deepEqual(await e.open(first,at.slot,aPriv,aad),message);
assert.deepEqual(await e.open(first,bt.slot,bPriv,aad),message);
assert.equal(await e.open(first,'synthetic-other:'+other.id,otherPriv,aad),null);
await assert.rejects(e.open(first,at.slot,otherPriv,aad));
await assert.rejects(e.open(first,at.slot,aPriv,'another-conversation:author-a'));
await assert.rejects(e.open(first,at.slot,aPriv,'synthetic-conversation:another-author'));
const corrupt=Buffer.from(first.ciphertext,'base64');corrupt[0]^=1;
await assert.rejects(e.open({...first,ciphertext:corrupt.toString('base64')},at.slot,aPriv,aad));
const wrapped=Buffer.from(first.e2e.k[at.slot],'base64');wrapped[wrapped.length-1]^=1;
await assert.rejects(e.open({...first,e2e:{...first.e2e,k:{...first.e2e.k,[at.slot]:wrapped.toString('base64')}}},at.slot,aPriv,aad));
await assert.rejects(e.seal([],message,aad),/no recipients/);
const extended=await e.rewrap(first.e2e,at.slot,aPriv,[{slot:ct.slot,pub:await ct.pub}]);
assert.ok(extended&&extended[ct.slot]);
const rewrapped={ciphertext:first.ciphertext,e2e:{...first.e2e,k:{...first.e2e.k,...extended}}};
assert.deepEqual(await e.open(rewrapped,ct.slot,addedPriv,aad),message);
const fingerprint=await e.fingerprint(a.pub);
assert.ok(typeof fingerprint==='string'&&fingerprint!==await e.fingerprint(b.pub));
console.log('PASS actual E2E: randomized seal, two recipients, rejected unauthorized device and wrong conversation/author, tamper rejection, authorized device rewrap, no plaintext marker');
