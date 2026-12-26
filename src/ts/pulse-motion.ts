/* Original Wave geometry. The visible art is always a fixed SVG viewBox;
 * time and the pointer only bend its sampled curves, never translate UI.
 * This module has no DOM, audio, clock, network or GPU dependency. */
const TAU=Math.PI*2;
const X0=-15,X1=405,STEP=6,N=(X1-X0)/STEP+1;
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,Number.isFinite(v)?v:0));
type Point={index:number;y:number;move:boolean};
export type PulsePath={points:readonly Point[];closed:boolean};
export type PulsePointer={u:number;strength:number};
export type PulseField={shift:Float32Array;spread:Float32Array};
export function createPulseField():PulseField{return {shift:new Float32Array(N),spread:new Float32Array(N)}}
/** The authored paths all share the same 390×176 field. Keep their outlines
 *  (including both sides of closed faces), with a 6-unit sample grid. */
export function compilePulsePath(source:string):PulsePath{
 const points:Point[]=[];
 for(const m of source.matchAll(/([ML])(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)){
  const x=Number(m[2]),y=Number(m[3]),index=(x-X0)/STEP;
  if(!Number.isInteger(index)||index<0||index>=N||!Number.isFinite(y))continue;
  points.push({index,y,move:m[1]==="M"});
 }
 return {points,closed:source.endsWith("Z")};
}
/** Fixed edge taper; differently phased harmonics produce a flowing
 *  fold/twist, not uniform translation. Pointer movement is an independent,
 *  compact deflection with a strictly bounded, spatially decaying influence. */
export function pulseField(field:PulseField,t:number,pointer:PulsePointer,energy=0,beat=0):void{
 t=Number.isFinite(t)?t:0;
 const px=clamp(pointer.u,0,1),strength=clamp(pointer.strength,-9,9);
 const audio=.022*clamp(energy,0,1)+.016*clamp(beat,0,1);
 for(let i=0;i<N;i++){
  const u=(X0+i*STEP)/390;
  const env=Math.sin(Math.PI*clamp(u,0,1))**2;
  const a=TAU*(1.15*u-.085*t),b=TAU*(2.10*u+.054*t);
  // A pair of travelling waves at different wavelengths. The edge envelope
  // is zero at both ends, including the mathematically extended end samples.
  const drift=env*(8.4*Math.sin(a)+4.2*Math.sin(b));
  const dist=(u-px)/.105;
  // A compact Gaussian with a smooth cutoff; beyond 3 sigma exactly zero.
  const influence=Math.abs(dist)<3?Math.exp(-.5*dist*dist)*(1-(dist/3)**2)**2:0;
  field.shift[i]=drift+env*strength*influence;
  field.spread[i]=1+env*(.155*Math.sin(TAU*(1.05*u-.067*t+.15))+audio);
 }
}
/** Fixed viewport, x never changes. A monotone final mapping guards the
 * outer boundary even on the more elaborate Impulse variant. */
export function pulsePathAt(path:PulsePath,field:PulseField):string{
 let d="";
 for(const {index,y,move} of path.points){
  const next=88+(y-88)*field.spread[index]!+field.shift[index]!;
  // Soft compression of outliers, preserving the order of parallel strands.
  const safe=next<10?10+8*Math.tanh((next-10)/8):next>166?166+8*Math.tanh((next-166)/8):next;
  d+=(move?"M":"L")+(X0+index*STEP)+" "+(Math.round(safe*10)/10);
 }
 return d+(path.closed?"Z":"");
}
