// Generated Android activities are intentionally not committed. Keep the
// status strip legible when the app theme differs from the device theme.
// This changes only the pristine Tauri entry Activity (and is idempotent).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packages=new Set(['app.meowave.desktop','app.meowave.preview','app.meowave.nativeqa']);
const original=(id)=>`package ${id}

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
`;
const patched=(id)=>`package ${id}

import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  // Meowave status chrome. Android 15+ makes the status bar transparent;
  // choose light symbols and draw protection solely under the actual bar.
  // A ViewOverlay drawable has neither a hitbox nor accessibility nodes,
  // consumes no insets and does not change the WebView's layout or theme.
  private val statusContrast = ColorDrawable(Color.BLACK)
  private var statusDecor: View? = null
  private val statusLayout = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
    updateStatusChrome()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(Color.BLACK))
    super.onCreate(savedInstanceState)
    val decor = window.decorView
    statusDecor = decor
    decor.overlay.add(statusContrast)
    decor.addOnLayoutChangeListener(statusLayout)
    decor.post { updateStatusChrome() }
  }

  private fun updateStatusChrome() {
    val decor = statusDecor ?: return
    WindowCompat.getInsetsController(window, decor).isAppearanceLightStatusBars = false
    val top = ViewCompat.getRootWindowInsets(decor)
      ?.getInsets(WindowInsetsCompat.Type.statusBars())?.top ?: 0
    val width = decor.width.coerceAtLeast(0)
    val height = top.coerceIn(0, decor.height.coerceAtLeast(0))
    if (statusContrast.bounds.right != width || statusContrast.bounds.bottom != height) {
      statusContrast.setBounds(0, 0, width, height)
      statusContrast.invalidateSelf()
    }
  }

  override fun onResume() {
    super.onResume()
    statusDecor?.post { updateStatusChrome() }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) statusDecor?.post { updateStatusChrome() }
  }

  override fun onDestroy() {
    statusDecor?.let { decor ->
      decor.removeOnLayoutChangeListener(statusLayout)
      decor.overlay.remove(statusContrast)
    }
    statusDecor = null
    super.onDestroy()
  }
}
`;

export function configureSystemChrome(root=process.cwd()) {
  root=fs.realpathSync(root);
  const id=JSON.parse(fs.readFileSync(path.join(root,'src-tauri/tauri.conf.json'),'utf8')).identifier;
  if(!packages.has(id))throw new Error('Unexpected Android application identifier');
  const main=path.join(root,'src-tauri/gen/android/app/src/main');
  const candidates=['java','kotlin'].map(dir=>path.join(main,dir,...id.split('.'),'MainActivity.kt')).filter(file=>fs.existsSync(file));
  if(candidates.length!==1)throw new Error('Expected exactly one generated MainActivity.kt; run tauri android init');
  const file=candidates[0];
  const relative=path.relative(root,fs.realpathSync(file));
  if(fs.lstatSync(file).isSymbolicLink()||!relative||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('Refusing to edit a linked or external activity');
  const actual=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
  const pristine=original(id),desired=patched(id);
  if(actual===desired)return false;
  if(actual!==pristine)throw new Error('Refusing to overwrite an existing MainActivity customization: '+path.relative(root,file));
  fs.writeFileSync(file,desired);
  return true;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log(configureSystemChrome()?'Configured native Android status contrast':'Native Android status contrast already configured');
}
