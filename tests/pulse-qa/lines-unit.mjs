/* Node 24+: node tests/pulse-qa/lines-unit.mjs */
import assert from 'node:assert/strict';
import {LINE_COUNT,pulseLinePath,readPulseStyle,savePulseStyle} from '../../src/ts/pulse-lines.ts';
const store=new Map();
globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))};
assert.equal(readPulseStyle(),'ribbon');
store.set('mw.pulse.style','untrusted');assert.equal(readPulseStyle(),'ribbon');
savePulseStyle('impulse');assert.equal(readPulseStyle(),'impulse');
savePulseStyle('ribbon');assert.equal(readPulseStyle(),'ribbon');
savePulseStyle('lines');assert.equal(readPulseStyle(),'lines');
savePulseStyle('bad');assert.equal(readPulseStyle(),'lines');
const strands=Array.from({length:LINE_COUNT},(_,i)=>pulseLinePath(i));
assert.equal(new Set(strands).size,LINE_COUNT);
const points=strands.map(s=>Array.from(s.matchAll(/[ML](-?\d+) (-?\d+\.\d+)/g),m=>[+m[1],+m[2]]));
for(const ps of points){assert.equal(ps.length,141);for(const [x,y] of ps){assert(x>=-15&&x<=405&&y>5&&y<171);}}
for(let x=0;x<points[0].length;x++)for(let i=1;i<points.length;i++)assert(points[i][x][1]>points[i-1][x][1],'adjacent contour lines are non-crossing');
console.log('PASS independently authored finite non-crossing Lines geometry and validated local style preference');
