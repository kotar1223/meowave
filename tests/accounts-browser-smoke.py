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
    ctx = browser.new_context(service_workers="block")
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.add_init_script("""
        localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}));
        window.calls=[];
        window.__TAURI__={core:{invoke:async(cmd,q)=>{
          calls.push([cmd,q]);
          if(cmd==="stream_info")return {port:18921};
          if(cmd==="list_connected_services")return [];
          if(cmd==="spotify_get_client_id")return "synthetic";
          if(cmd==="spotify_login")return {id:"test",name:"Test Account"};
          if(cmd==="acc_status")return {connected:false};
          return null;
        }},event:{listen:async()=>()=>{}}};
    """)
    page.goto("https://meowave.test/")
    page.wait_for_function("window.MW_LEGACY_READY && typeof S !== 'undefined'")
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
    assert not page.evaluate("calls.some(([cmd])=>['acc_login','acc_paste','ym_login_window','ym_login_start'].includes(cmd))")
    browser.close()
    print("Provider accounts smoke passed")
