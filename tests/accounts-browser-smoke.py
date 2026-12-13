"""Offline smoke. Run: python tests/accounts-browser-smoke.py BUILD_DIR CHROMIUM."""
from pathlib import Path
import mimetypes
import sys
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
    browser = pw.chromium.launch(executable_path=sys.argv[2], args=["--no-sandbox", "--disable-background-networking"])
    ctx = browser.new_context(service_workers="block", viewport={"width":390,"height":844}, has_touch=True, is_mobile=True, user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36")
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.add_init_script("""
        localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}));
        window.calls=[];window.mockLogin={status:"idle"};
        window.__TAURI__={core:{invoke:async(cmd,q)=>{
          calls.push([cmd,q]);
          if(cmd==="stream_info")return {port:18921};
          if(cmd==="private_download_dir")return "/fixture/Downloads";
          if(cmd==="download_track")return "/fixture/Downloads/test.ogg";
          if(cmd==="local_offline")return [{id:"local-fixture-file"}];
          if(cmd==="list_connected_services")return ["sp"];
          if(cmd==="spotify_get_client_id")return "synthetic";
          if(cmd==="spotify_login"){window.mockLogin={status:"pending"};return null}
          if(cmd==="spotify_login_status")return window.mockLogin;
          if(cmd==="spotify_me")return window.mockLogin.account||null;
          if(cmd==="acc_status")return {connected:false};
          return null;
        }},event:{listen:async()=>()=>{}}};
    """)
    page.goto("https://meowave.test/")
    page.wait_for_function("window.MW_LEGACY_READY && typeof S !== 'undefined'")
    page.wait_for_function("document.documentElement.dataset.os==='android' && S.dlDir==='/fixture/Downloads'")
    page.evaluate("openSettings('lib')")
    assert not page.locator('#dl-pick').is_visible()
    assert not page.locator('#dl-ask').is_visible()
    page.evaluate("closeSettings(true)")
    page.evaluate("()=>{window.task=downloadTrack({id:'demo',s:'sc',t:'Fixture',a:'Tester'})}")
    page.locator('#download-options [data-dl-ok]').click()
    page.wait_for_function("calls.some(([cmd,q])=>cmd==='download_track' && q.folder==='/fixture/Downloads' && q.output==='original')")
    page.evaluate("openSettings('acc')")
    assert "VK Music" in page.locator("#accounts").inner_text()
    assert page.locator("[data-accpaste]").count() == 0
    for service in ("ytm", "sc", "dz", "ym"):
        site = page.locator(f'[data-accin="{service}"]')
        assert site.inner_text() == "Open website"
        site.click()
        page.wait_for_function("(s)=>calls.some(([cmd,q])=>cmd==='acc_login_browser'&&q.service===s)", arg=service)
        assert not page.locator(f'[data-accout="{service}"]').count()
    page.locator("[data-sp-cid-toggle]").click()
    assert "http://127.0.0.1:8080/callback" in page.locator("#accounts").inner_text()
    page.locator('[data-accin="sp"]').click()
    page.wait_for_function("calls.filter(([cmd])=>cmd==='spotify_login').length===1")
    page.wait_for_function("calls.some(([cmd])=>cmd==='spotify_login_status')")
    page.locator('[data-accin="sp"][aria-busy="true"]').wait_for()
    page.evaluate("""
      window.mockLogin={status:"connected",account:{id:"test",name:"Test Account"}};
      document.dispatchEvent(new Event('visibilitychange'));
    """)
    page.locator('[data-accout="sp"]').wait_for()
    assert "Test Account" in page.locator('[data-acc-card="sp"]').inner_text()
    assert not page.evaluate("calls.some(([cmd])=>['acc_login','acc_paste','ym_login_window','ym_login_start'].includes(cmd))")
    browser.close()
    print("Provider accounts smoke passed")
