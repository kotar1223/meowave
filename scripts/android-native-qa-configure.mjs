// QA-only fresh disposable checkout. Set identifier BEFORE android init so
// the Android JNI namespace and private data directory remain in agreement.
import fs from 'node:fs';
const expected = 'refs/heads/focus-next-native-qa';
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== 'kotar1223/meowave' || process.env.GITHUB_REF !== expected || fs.existsSync('src-tauri/gen/android/app/src')) {
  throw new Error('Native QA config is reserved for its fresh isolated Actions branch');
}
const file = 'src-tauri/tauri.conf.json';
const conf = JSON.parse(fs.readFileSync(file, 'utf8'));
if (conf.identifier !== 'app.meowave.desktop') throw new Error('Unexpected base application id');
conf.identifier = 'app.meowave.nativeqa';
conf.productName = 'Meowave Native QA';
// Keep production CSP, permissions and native transport unchanged. Debug
// status is from the normal debug build, never a release/devtools change.
fs.writeFileSync(file, JSON.stringify(conf, null, 2) + '\n');
