/** Original procedural satin-ribbon geometry, in the existing 390×176 Wave
 * field. These are geometry only: not a song waveform, not synthetic beat
 * data, no reference artwork, no network, and no per-frame regeneration. */
export const RIBBON_STRANDS=16;
const W=390,TAU=Math.PI*2;
const sample=(x:number,q:number)=>{
 const u=x/W,env=Math.max(0,Math.sin(Math.PI*Math.min(1,Math.max(0,u))));
 // The asymmetric folds and smooth breathing line resemble a lit silk ribbon
 // suspended across the field, not a row of identical decorative EQ bars.
 const spine=87+28*Math.sin(TAU*(1.04*u-.16))-12*Math.sin(TAU*(2.03*u+.09));
 const spread=2+env*(12+24*(.5+.5*Math.sin(TAU*(1.22*u-.26))));
 const curve=5*env*Math.sin(TAU*(1.75*u+.18))*q*q;
 return spine+q*spread+curve
};
function points(q:number):[number,number][]{
 q=Math.max(-1,Math.min(1,Number.isFinite(q)?q:0));const out:[number,number][]=[];
 for(let x=-15;x<=405;x+=3)out.push([x,sample(x,q)]);return out
}
const trace=(ps:readonly [number,number][],start: "M"|"L")=>ps.map(([x,y],i)=>(i===0?start:"L")+x+" "+y.toFixed(2)).join("");
/** Parallel contours follow the same folded surface without crossing. */
export function ribbonPath(q:number):string{return trace(points(q),"M")}
/** Closed face along two contours: a luminous translucent plane with edge
 * lighting. Use at most a few fills/strokes; no heavy animated blur mesh. */
export function ribbonFace(q0:number,q1:number):string{
 return trace(points(Math.min(q0,q1)),"M")+trace(points(Math.max(q0,q1)).reverse(),"L")+"Z"
}
