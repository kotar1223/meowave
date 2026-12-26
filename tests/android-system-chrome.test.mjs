import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {configureSystemChrome} from '../scripts/android-system-chrome.mjs';

// Exact Tauri CLI 2.11.4 MainActivity template, independent of generator.
const pristine=id=>`package ${id}

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
`;
function fixture(id='app.meowave.desktop',dir='java',content=pristine(id)){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'meowave-system-chrome-'));
 const file=path.join(root,'src-tauri/gen/android/app/src/main',dir,...id.split('.'),'MainActivity.kt');
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);
 fs.writeFileSync(path.join(root,'src-tauri/tauri.conf.json'),JSON.stringify({identifier:id}));
 return {root,file,close:()=>fs.rmSync(root,{recursive:true,force:true})};
}

test('native status contrast patches exactly the known desktop/preview/native QA activity, idempotently',()=>{
 for(const [id,dir] of [['app.meowave.desktop','java'],['app.meowave.preview','kotlin'],['app.meowave.nativeqa','java']]){
  const f=fixture(id,dir);try{
   assert.equal(configureSystemChrome(f.root),true);
   const src=fs.readFileSync(f.file,'utf8');
   assert.match(src,new RegExp(`^package ${id.replaceAll('.','\\.')}`));
   assert.match(src,/enableEdgeToEdge\(statusBarStyle = SystemBarStyle\.dark\(Color\.BLACK\)\)/);
   assert.match(src,/isAppearanceLightStatusBars = false/);
   assert.match(src,/WindowInsetsCompat\.Type\.statusBars\(\)/);
   assert.match(src,/decor\.overlay\.add\(statusContrast\)/);
   assert.match(src,/decor\.overlay\.remove\(statusContrast\)/);
   assert.match(src,/top\.coerceIn\(0, decor\.height\.coerceAtLeast\(0\)\)/);
   assert.match(src,/statusContrast\.invalidateSelf\(\)/);
   assert.match(src,/removeOnLayoutChangeListener\(statusLayout\)/);
   assert.doesNotMatch(src,/setOnApplyWindowInsetsListener|navigationBarColor|isAppearanceLightNavigationBars|setPadding|addJavascriptInterface|addView\(/);
   assert.equal(configureSystemChrome(f.root),false);assert.equal(fs.readFileSync(f.file,'utf8'),src);
  }finally{f.close()}
 }
});
test('existing native customizations, ambiguous targets and unknown packages are not overwritten',()=>{
 const f=fixture('app.meowave.desktop','java',pristine('app.meowave.desktop')+'// custom\n');
 try{assert.throws(()=>configureSystemChrome(f.root),/Refusing to overwrite/);assert.match(fs.readFileSync(f.file,'utf8'),/custom/)}finally{f.close()}
 const a=fixture();try{
  const other=a.file.replace(`${path.sep}java${path.sep}`,`${path.sep}kotlin${path.sep}`);fs.mkdirSync(path.dirname(other),{recursive:true});fs.copyFileSync(a.file,other);
  assert.throws(()=>configureSystemChrome(a.root),/exactly one/);assert.equal(fs.readFileSync(a.file,'utf8'),pristine('app.meowave.desktop'));
 }finally{a.close()}
 const u=fixture('app.example.other');try{assert.throws(()=>configureSystemChrome(u.root),/Unexpected/)}finally{u.close()}
});
