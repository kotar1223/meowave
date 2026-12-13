"""Offline smoke. Run: python tests/cloud-sync-browser-smoke.py BUILD_DIR CHROMIUM."""
import io
import mimetypes
import sys
import wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()

def route(r):
    url = urlparse(r.request.url)
    if url.hostname != "meowave.test":
        return r.abort()
    f = (root / (url.path.lstrip("/") or "index.html")).resolve()
    if not f.is_relative_to(root) or not f.is_file():
        return r.fulfill(status=404, body="")
    return r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or "application/octet-stream")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2], args=["--no-sandbox", "--mute-audio"])
    ctx = browser.new_context(service_workers="block", viewport={"width": 1366, "height": 840})
    ctx.route("**/*", route)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""
        localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}));
        window.__TAURI__={core:{invoke:async(cmd,q)=>{
          if(cmd==="stream_info")return {port:18921};
          if(cmd==="list_connected_services")return [];
          if(cmd==="ytm_playlist_tracks")return new Promise(r=>window.finishImport=r);
          return null;
        }},event:{listen:async()=>()=>{}}};
    """)
    page.goto("https://meowave.test/")
    page.wait_for_function("window.MW_LEGACY_READY && typeof S !== 'undefined'")
    page.locator('[data-nav=library]').click()
    page.locator('#libtabs [data-tab=loc]').click()
    wav=io.BytesIO()
    with wave.open(wav, 'wb') as w:
        w.setparams((1,2,8000,0,'NONE','not compressed'))
        w.writeframes(bytes(8000*2))
    with page.expect_file_chooser() as picker:
        page.locator('#libbody #locadd2, #libbody [data-loc-add]').first.click() if page.locator('#libbody #locadd2, #libbody [data-loc-add]').count() else page.locator('#libbody button').filter(has_text='Add files').first.click()
    picker.value.set_files({'name':'Synthetic - One.wav','mimeType':'audio/wav','buffer':wav.getvalue()})
    page.wait_for_function("TRACKS.some(t=>t.s==='local'&&t.t==='One')")
    page.evaluate("openSettings('lib')")
    page.locator('#datareset').click()
    page.locator('#modal-ok').click()
    page.wait_for_function("Array.from(document.querySelectorAll('.toast')).some(t=>t.textContent.includes('Favorites and history cleared'))")
    assert page.evaluate("TRACKS.some(t=>t.s==='local'&&t.t==='One')")
    page.evaluate("showSettingsTab('acc')")
    page.locator('#acc-link-imp').click()
    page.locator('#import-url').fill('https://music.youtube.com/playlist?list=PLabcDEF123456')
    page.locator('#import-fetch-btn').click()
    page.wait_for_function('!!window.finishImport')
    page.locator('#import-url').fill('')
    page.evaluate("finishImport([{s:'ytm',id:'AbCdEf12345',t:'Synthetic'}])")
    assert page.locator('#import-run-btn').is_disabled()
    assert page.locator('#import-detected').is_hidden()
    assert not errors, errors
    browser.close()
    print("Cloud-sync UI: reset preserves WAV; stale import cannot be submitted")
