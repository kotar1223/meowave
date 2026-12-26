/* An original horizontal filament field. Geometry only; the existing
 * Pulse compositor owns rise/fall, color, real local audio, and motion gates. */
export type PulseStyle="ribbon"|"impulse"|"lines";
export const PULSE_STYLES:readonly PulseStyle[]=["ribbon","impulse","lines"];
const KEY="mw.pulse.style";
export const isPulseStyle=(value:unknown):value is PulseStyle=>value==="ribbon"||value==="impulse"||value==="lines";
export function readPulseStyle():PulseStyle{
 try{const raw=localStorage.getItem(KEY);return isPulseStyle(raw)?raw:"ribbon"}catch{return "ribbon"}
}
export function savePulseStyle(style:PulseStyle):void{
 if(!isPulseStyle(style))return;
 try{localStorage.setItem(KEY,style)}catch{}
}
export const LINE_COUNT=28;
/** Each finite strand is a distinct, open path. Spacing changes gently
 * across the screen, but adjacent strands never cross. No reference pixels,
 * no image, and no music are used to generate the shape. */
export function pulseLinePath(index:number,count=LINE_COUNT):string{
 const n=Number.isFinite(count)?Math.max(2,Math.min(40,Math.floor(count))):LINE_COUNT;
 const i=Number.isFinite(index)?Math.max(0,Math.min(n-1,index)):0;
 const q=2*i/(n-1)-1,tau=2*Math.PI;
 let path="";
 for(let x=-15;x<=405;x+=3){
  const u=x/390;
  const spine=88+17*Math.sin(tau*(1.12*u-.18))+9*Math.sin(tau*(2.08*u+.095));
  const spread=19+18*(.5+.5*Math.sin(tau*(1.4*u-.11)))+9*Math.exp(-(((u-.72)/.25)**2));
  const shear=3*q*q*Math.sin(tau*(1.65*u+.1));
  const y=spine+spread*q+shear;
  path+=(x===-15?"M":"L")+x+" "+y.toFixed(2);
 }
 return path;
}
