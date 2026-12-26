import test from "node:test";
import assert from "node:assert/strict";
import {ambientPalette,worstShellContrast,contrast} from "../src/ts/focus/ambient-palette.ts";
const colors=[[0,0,0],[255,255,255],[255,0,50],[30,255,240],[80,40,255],[120,120,120],[19,32,52]];
test("all themes, extreme artwork and explicit colors remain readable",()=>{
 for(const dark of [true,false])for(const background of colors)for(const tint of colors)
 for(const foreground of colors)for(const muted of colors){
  const p=ambientPalette({background,foreground,muted,dark,tint,strength:.22});
  assert.ok(worstShellContrast(p.foreground,p.base,p.opacity)>=4.5-1e-6);
  assert.ok(worstShellContrast(p.muted,p.base,p.opacity)>=4.5-1e-6);
  assert.ok(contrast(p.foreground,p.panel)>=4.5-1e-6);
  assert.ok(contrast(p.muted,p.panel)>=4.5-1e-6);
  assert.ok(p.opacity<1);
 }
});
test("distinct cover colors and unchanged readable custom theme",()=>{
 const input={background:[20,20,22],foreground:[246,246,246],muted:[188,188,190],dark:true,strength:.22};
 const a=ambientPalette({...input,tint:[250,45,75]}),b=ambientPalette({...input,tint:[31,250,81]});
 assert.ok(a.base[0]>a.base[1]);assert.ok(b.base[1]>b.base[0]);assert.notDeepEqual(a.base,b.base);
 const p=ambientPalette({background:[12,23,36],foreground:[245,245,245],muted:[230,230,230],dark:true});
 assert.deepEqual(p.base,[12,23,36]);assert.deepEqual(p.foreground,[245,245,245]);
});
