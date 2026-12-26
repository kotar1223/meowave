// CI-only identity for isolated Android preview/debug packages. The static
// local metadata contains only public commit/branch/package identity, and
// never changes production versions, signatures, or updater settings.
import fs from 'node:fs';
const kind=process.argv[2];
const pkg={preview:'app.meowave.preview','native-qa':'app.meowave.nativeqa'}[kind];
const branch=String(process.env.GITHUB_REF||'').replace(/^refs\/heads\//,'');
const commit=String(process.env.GITHUB_SHA||'').toLowerCase();
const conf=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'));
if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='kotar1223/meowave'||!pkg||conf.identifier!==pkg||!/^refs\/heads\//.test(process.env.GITHUB_REF||'')||!/^[-A-Za-z0-9._/]{1,100}$/.test(branch)||!/^[0-9a-f]{40}$/u.test(commit))throw new Error('Invalid isolated build identity');
if(kind==='native-qa'&&branch!=='focus-next-native-qa')throw new Error('Native QA build on unexpected branch');
const info={kind,commit,branch,packageId:pkg};
fs.writeFileSync('src/build-info.js',`/* Public identity for this isolated package. */\nwindow.MWBuildInfo=Object.freeze(${JSON.stringify(info)});\n`);
