/** Shared ambient RGB, bounded against even a black or white moving backdrop. */
export type RGB=readonly [number,number,number];
export type AmbientInput={background:RGB;foreground:RGB;muted:RGB;dark:boolean;tint?:RGB|null;strength?:number;opacity?:number};
const BLACK:RGB=[0,0,0],WHITE:RGB=[255,255,255];
const clip=(x:number)=>Math.max(0,Math.min(1,x));
export function mixRgb(a:RGB,b:RGB,weight:number):RGB{
 const k=clip(weight);return [0,1,2].map(i=>Math.round(a[i]!*(1-k)+b[i]!*k)) as unknown as RGB;
}
const luminance=(rgb:RGB)=>rgb.reduce((sum,c,i)=>{
 const v=c/255,q=v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);return sum+q*[.2126,.7152,.0722][i]!;
},0);
export function contrast(a:RGB,b:RGB):number{
 const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export function worstShellContrast(fg:RGB,base:RGB,opacity:number):number{
 const lo=mixRgb(BLACK,base,opacity),hi=mixRgb(WHITE,base,opacity);
 const f=luminance(fg),l=luminance(lo),h=luminance(hi);
 return f>=l&&f<=h?1:Math.min(contrast(fg,base),contrast(fg,lo),contrast(fg,hi));
}
function adjust(from:RGB,to:RGB,check:(x:RGB)=>boolean):RGB{
 if(check(from))return from;if(!check(to))return to;
 let lo=0,hi=1;for(let i=0;i<14;i++){const m=(lo+hi)/2;if(check(mixRgb(from,to,m)))hi=m;else lo=m;}
 return mixRgb(from,to,hi);
}
export function ambientPalette(input:AmbientInput){
 const dark=input.dark,neutral=dark?BLACK:WHITE,readable=dark?WHITE:BLACK;
 // Match the preceding reading-layer transparency. Keep an enabled moving
 // cover or wallpaper visible, with solid chrome following the same hue.
 const opacity=input.opacity??(dark?.82:.89),target=5.1;
 let base=mixRgb(input.background,input.tint??input.background,input.tint?(input.strength??.18):0);
 base=adjust(base,neutral,b=>worstShellContrast(readable,b,opacity)>=target);
 if(worstShellContrast(input.foreground,neutral,opacity)>=target)base=adjust(base,neutral,b=>worstShellContrast(input.foreground,b,opacity)>=target);
 const foreground=adjust(input.foreground,readable,f=>worstShellContrast(f,base,opacity)>=target);
 const muted=adjust(input.muted,foreground,f=>worstShellContrast(f,base,opacity)>=target);
 return {base,foreground,muted,opacity,panel:mixRgb(base,foreground,.025)};
}
