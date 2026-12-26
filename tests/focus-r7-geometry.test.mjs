import {test} from "node:test";
import assert from "node:assert/strict";
import {ribbonFace,ribbonPath,RIBBON_STRANDS} from "../src/ts/pulse-ribbon.ts";
import {preferredCollectionLayout,isCollectionLayout} from "../src/ts/focus/collections-layout.ts";
import {PULSE_STYLES,isPulseStyle} from "../src/ts/pulse-lines.ts";
const coords=s=>[...s.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>m.slice(1).map(Number));
test("ribbon has bounded finite closed face and noncrossing distinct contour geometry",()=>{
 const paths=Array.from({length:RIBBON_STRANDS},(_,i)=>ribbonPath(-1+2*i/(RIBBON_STRANDS-1))),all=paths.map(coords);
 assert.equal(new Set(paths).size,RIBBON_STRANDS);assert(all.every(p=>p.length>100&&p.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&y>=0&&y<=176)));
 for(let k=0;k<all[0].length;k++)for(let i=1;i<all.length;i++)assert(all[i][k][1]>=all[i-1][k][1]-.02,`crossed ${i} at ${k}`);
 const face=ribbonFace(-1,1);assert(face.endsWith("Z")&&coords(face).length===all[0].length*2);
 assert.equal(face,ribbonFace(1,-1));assert(!/NaN|Infinity/.test(ribbonPath(NaN)));
});
test("layout accepts only explicit valid device preference; fresh mobile compact and desktop covers",()=>{
 assert.equal(preferredCollectionLayout(null,true),"compact");assert.equal(preferredCollectionLayout(null,false),"grid");
 assert.equal(preferredCollectionLayout("grid",true),"grid");assert.equal(preferredCollectionLayout("compact",false),"compact");assert(!isCollectionLayout("other"));
});
test("all three actual authored styles remain selectable",()=>{
 assert.deepEqual(PULSE_STYLES,["ribbon","impulse","lines"]);assert(PULSE_STYLES.every(isPulseStyle));assert(!isPulseStyle("fake"));
});
