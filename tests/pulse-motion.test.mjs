import {test} from "node:test";
import assert from "node:assert/strict";
import {ribbonFace,ribbonPath,RIBBON_STRANDS} from "../src/ts/pulse-ribbon.ts";
import {compilePulsePath,createPulseField,pulseField,pulsePathAt} from "../src/ts/pulse-motion.ts";
const points=s=>[...s.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>m.slice(1).map(Number));
const near=(u,strength,t=6.7)=>{const f=createPulseField();pulseField(f,t,{u,strength});return f};
test("clock bends the idle spine and fixes endpoints, not an XY translation",()=>{
 const path=compilePulsePath(ribbonPath(0)),a=points(pulsePathAt(path,near(.5,0,0))),b=points(pulsePathAt(path,near(.5,0,2)));
 assert.equal(a.length,71);assert.equal(b.length,a.length);
 assert.deepEqual(a.map(p=>p[0]),b.map(p=>p[0]));
 assert.deepEqual(a[0],b[0]);assert.deepEqual(a.at(-1),b.at(-1));
 assert(a.some((p,i)=>Math.abs(p[1]-b[i][1])>5),"idle must visibly bend");
});
test("local pointer deformation fades to zero outside nearby columns and doesn't drag the centroid",()=>{
 for(const u of [.15,.3,.5,.7,.85]){
  const a=near(u,0),b=near(u,9);
  const delta=a.shift.map((v,i)=>Math.abs(v-b.shift[i]));
  assert(Math.max(...delta)<=9.00001);
  assert(Math.max(...delta)>0.1);
  assert(delta.reduce((sum,v)=>sum+v,0)/delta.length<2.8);
  assert(delta.every((v,i)=>Math.abs((i*6-15)/390-u)<.3150001||v<.00001));
  assert.deepEqual(a.spread,b.spread);
 }
});
test("animated ribbon remains finite and ordered; face closed; x always anchored",()=>{
 const lines=Array.from({length:RIBBON_STRANDS},(_,i)=>compilePulsePath(ribbonPath(-1+2*i/(RIBBON_STRANDS-1))));
 const face=compilePulsePath(ribbonFace(-1,1));
 for(let step=0;step<80;step++){
  const f=near((step%7)/6,(step%2?1:-1)*9,step*.41);
  const paths=lines.map(path=>points(pulsePathAt(path,f)));
  for(let i=0;i<paths[0].length;i++)for(let j=0;j<paths.length;j++){
    const [x,y]=paths[j][i];assert.equal(x,-15+i*6);assert(y>=0&&y<=176);
    if(j)assert(y>=paths[j-1][i][1]-.02);
  }
  const d=pulsePathAt(face,f);assert(d.endsWith("Z"));assert.equal(points(d).length,142);assert(!/NaN|Infinity/.test(d));
 }
});
test("audio response adds a small bounded spread, never artificial signal or offset",()=>{
 const a=near(.5,0),b=createPulseField();pulseField(b,6.7,{u:.5,strength:0},1,1);
 assert.deepEqual(a.shift,b.shift);assert(b.spread.every((v,i)=>v-a.spread[i]>=-.000001&&v-a.spread[i]<=.038001));
});
