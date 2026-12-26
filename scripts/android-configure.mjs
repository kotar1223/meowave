// Run from the repository root. "preview" is for a disposable CI checkout
// only; setting the identifier *before* init keeps Tauri's JNI namespace,
// Android applicationId and app-private data directory in agreement.
import fs from 'node:fs';
import path from 'node:path';
import {configureSystemChrome} from './android-system-chrome.mjs';

const config = 'src-tauri/tauri.conf.json';
const project = 'src-tauri/gen/android/app/src';
const mode = process.argv[2];
if (mode === 'preview') {
  if (process.env.GITHUB_ACTIONS !== 'true' || fs.existsSync(project)) {
    throw new Error('Prepare the preview only in a fresh Actions checkout before android init');
  }
  const conf = JSON.parse(fs.readFileSync(config, 'utf8'));
  if (conf.identifier !== 'app.meowave.desktop') throw new Error('Unexpected base identifier');
  conf.identifier = 'app.meowave.preview';
  conf.productName = 'Meowave Preview';
  fs.writeFileSync(config, JSON.stringify(conf, null, 2) + '\n');
} else if (mode === 'release') {
  // Unlike debug, a release WebView rejects HTTP by default. Allow only the
  // in-process media proxy and Tauri's virtual asset origin, not public hosts.
  if (!fs.existsSync(path.join(project, 'main/AndroidManifest.xml'))) {
    throw new Error('Run tauri android init before configuring the release');
  }
  configureSystemChrome();
  const resources = ['AndroidManifest.xml', 'res/xml/meowave_network.xml'];
  // The Android project is generated and git-ignored. Copy our launcher
  // assets into the higher-priority release source set, leaving debug and
  // existing generated project customizations alone.
  for (const density of ['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi']) {
    for (const icon of ['ic_launcher','ic_launcher_round','ic_launcher_foreground','ic_launcher_background','ic_launcher_monochrome']) {
      resources.push(`res/mipmap-${density}/${icon}.png`);
    }
  }
  for (const api of [26,33]) {
    for (const icon of ['ic_launcher','ic_launcher_round']) {
      resources.push(`res/mipmap-anydpi-v${api}/${icon}.xml`);
    }
  }
  if (JSON.parse(fs.readFileSync(config, 'utf8')).identifier === 'app.meowave.preview') {
    resources.push('res/values/meowave_preview.xml');
  }
  for (const name of resources) {
    const dest = path.join(project, 'release', name);
    const data = fs.readFileSync(new URL('./android-release/' + name, import.meta.url));
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    if (fs.existsSync(dest) && !data.equals(fs.readFileSync(dest))) {
      throw new Error('Refusing to overwrite an existing Android customization: ' + dest);
    }
    fs.writeFileSync(dest, data);
  }
} else {
  throw new Error('Usage: node scripts/android-configure.mjs preview|release');
}
