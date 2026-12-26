/* Pure independent tests with synthetic pixel arrays, no browser/remote I/O.
   node --test? Run: node palette-unit.mjs /path/to/src/ts/pulse-palette.ts */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
globalThis.window={};
let imageConstructed=0,fetches=0;
globalThis.Image=class {constructor(){imageConstructed++;throw Error('must not fetch a remote cover for decoration')}};
globalThis.fetch=async()=>{fetches++;throw Error('network prohibited')};
const store=new Map();
globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))};
globalThis.document={baseURI:'https://meowave.test/',images:[],dispatchEvent:()=>true,
  createElement:()=>({getContext:()=>({drawImage(){},getImageData(){let e=new Error('canvas tainted');e.name='SecurityError';throw e}})})};
const {paletteFromPixels,coverPulsePalette,readPulsePrefs,savePulsePrefs}=await import(pathToFileURL(resolve(process.argv[2])));
const C=[[230,40,50],[35,205,80],[35,90,235],[235,165,25]];
const px=(arr,count=256)=>new Uint8ClampedArray(arr.flatMap(c=>Array.from({length:count},()=>[...c,255]).flat()));
const real=paletteFromPixels(px(C));
assert.equal(real.length,4,real);
const rgb=s=>s.match(/[0-9]+/g).map(Number);
function hue([r,g,b]){
 let hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
 if(!d)return 0;let h=hi===r?(g-b)/d:hi===g?2+(b-r)/d:4+(r-g)/d;
 return ((h*60)%360+360)%360;
}
function nearHue(a,b){let d=Math.abs(hue(a)-hue(b));return Math.min(d,360-d)<12}
assert.equal(new Set(real.map(s=>C.findIndex(c=>nearHue(rgb(s),c)))).size,4,real);
assert.ok(real.every(s=>C.some(c=>nearHue(rgb(s),c))),real);
assert.deepEqual(paletteFromPixels(px([[45,45,45],[100,100,100],[180,180,180],[240,240,240]])),[]);
assert.deepEqual(paletteFromPixels(new Uint8ClampedArray([...px([[100,100,100]]),250,0,0,255,0,250,0,255])),[],'sparse speckles do not make a decorative palette');
assert.deepEqual(paletteFromPixels(px([[25,80,220],[33,75,210],[35,92,232]])),[],'single blue hue variants must not manufacture a multi-color palette');
assert.deepEqual(paletteFromPixels(new Uint8ClampedArray([230,40,50,0,35,205,80,30,35,90,235,0])),[]);
assert.equal((await coverPulsePalette('https://cover.invalid/already-not-loaded.png')).reason,'unavailable');
assert.equal((await coverPulsePalette('data:image/svg+xml,not-needed')).reason,'unavailable');
assert.equal((await coverPulsePalette(null)).reason,'unavailable');
const tainted='https://cover.invalid/tainted.png';
document.images=[{complete:true,naturalWidth:24,naturalHeight:24,currentSrc:tainted,src:tainted}];
assert.equal((await coverPulsePalette(tainted)).reason,'unavailable');
assert.equal(imageConstructed,0);assert.equal(fetches,0);
const existing='https://cover.invalid/already-authorized-decoded.png';
window.MWPulsePalette.remember(existing,px(C));
const reuse=await coverPulsePalette(existing);
assert.equal(reuse.reason,'ready');assert.deepEqual(reuse.colors,real);
assert.equal(imageConstructed,0);assert.equal(fetches,0);
assert.deepEqual(readPulsePrefs(),{mode:'white',glow:40});
store.set('mw.pulse.color','broken');store.set('mw.pulse.glow','NaN');
assert.deepEqual(readPulsePrefs(),{mode:'white',glow:40});
savePulsePrefs({mode:'artwork',glow:65});
assert.deepEqual(readPulsePrefs(),{mode:'artwork',glow:65});
store.set('mw.pulse.glow','700');assert.equal(readPulsePrefs().glow,100);
store.set('mw.pulse.glow','-100');assert.equal(readPulsePrefs().glow,0);
console.log('PASS pure actual palette module: 4 source hues, gray/transparent/speckles, hue dedup, unavailable/tainted no Image or fetch, authorized decoded cache, preference defaults/bounds/persistence',real);
