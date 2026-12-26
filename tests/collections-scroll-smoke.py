"""Offline smoke through the built desktop/mobile interface.

Run: python3 tests/collections-scroll-smoke.py /path/to/dist /path/to/chromium
Requires Python Playwright. No live accounts or remote media.
"""
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()

BRIDGE = """
localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'ru',lite:true}));
window.__TAURI__={core:{invoke:async(cmd,q)=>{
 if(cmd==='stream_info')return {port:18921};
 if(cmd==='audio_caps')return {ok:false};
 if(cmd==='list_connected_services')return [];
 if(cmd==='feeds_home'){
  return Array.from({length:12},(_,i)=>({title:'Offline shelf '+i,cards:
   Array.from({length:9},(_,j)=>({kind:'track',id:'offline-'+j,t:'Song '+j,s:q.service,
     track:{s:q.service,id:'offline-'+j,t:'Song '+j,a:'Test',mode:'local',d:120}}))}));
 }
 return null;
}},event:{listen:async()=>()=>{}}};
"""

def handle(route):
    url = urlparse(route.request.url)
    if url.hostname != "meowave.test":
        route.abort()
        return
    path = (root / url.path.lstrip("/")).resolve()
    if path == root:
        path = root / "index.html"
    if not path.is_relative_to(root) or not path.is_file():
        route.fulfill(status=404, body="missing")
        return
    route.fulfill(path=path, content_type=mimetypes.guess_type(str(path))[0]
                  or "application/octet-stream")

def swipe(cdp, x, y, dx, dy):
    def point(a, b):
        return [{"x": a, "y": b, "id": 0}]
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": point(x, y)})
    for fraction in (0.25, 0.5, 0.75, 1):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove",
                   "touchPoints": point(x + dx*fraction, y + dy*fraction)})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2], args=["--no-sandbox", "--mute-audio"])
    for mobile in (False, True):
        ctx = browser.new_context(viewport={"width": 390, "height": 844} if mobile else
                                  {"width": 1366, "height": 840}, has_touch=mobile,
                                  reduced_motion="reduce", service_workers="block")
        ctx.route("**/*", handle)
        page = ctx.new_page()
        page.set_default_timeout(4500)
        page.add_init_script(BRIDGE)
        page.goto("https://meowave.test/" + ("?mobile=1" if mobile else ""))
        page.wait_for_function("window.MWDISC && S.view==='home'")
        page.evaluate("()=>{svc('ytm').on=true;svc('ytm').conn=true;renderSrv()}")
        toggle = page.locator("#hs-toggle")
        body = page.locator("#hs-body")
        assert "Пролистните" in toggle.inner_text()

        def state(open):
            want = "true" if open else "false"
            assert toggle.get_attribute("aria-expanded") == want
            assert body.evaluate("(el)=>el.inert") is not open

        state(False)
        toggle.focus()
        page.keyboard.press("Enter")
        state(True)
        page.keyboard.press("PageUp")
        state(False)
        page.keyboard.press("ArrowDown")
        state(True)
        page.keyboard.press("Space")
        state(False)

        if mobile:
            cdp = ctx.new_cdp_session(page)
            # Horizontal swipes over blank home must not open the sheet.
            flow = page.locator(".pulse-home-scroll")
            flow_bounds = flow.bounding_box()
            swipe(cdp, flow_bounds["x"]+35, flow_bounds["y"]+flow_bounds["height"]*.6, 150, -5)
            state(False)
            # Focus Home can scroll; ordinary content gestures must not steal it.
            swipe(cdp, flow_bounds["x"]+12, flow_bounds["y"]+flow_bounds["height"]*.76, 0, -110)
            page.wait_for_timeout(240)
            state(False)
            if flow.evaluate("el=>el.scrollHeight>el.clientHeight+1"):
                assert flow.evaluate("el=>el.scrollTop")>0
            # The visible Collections grip still supports the pull-up gesture.
            grip = toggle.bounding_box()
            swipe(cdp, grip["x"]+grip["width"]*.5, grip["y"]+grip["height"]*.5, 0, -110)
            state(True)
            pos = toggle.bounding_box()
            swipe(cdp, pos["x"]+50, pos["y"]+pos["height"]/2, 0, 100)
            state(False)
        else:
            page.mouse.move(840, 500)
            page.mouse.wheel(120, 10)
            page.wait_for_timeout(240)
            state(False)
            page.mouse.wheel(0, 75)
            page.wait_for_timeout(240)
            state(True)
            body.get_by_text("Offline shelf 0", exact=True).wait_for(state="visible")
            row = body.locator(".hs-row").first
            pos = row.bounding_box()
            page.mouse.move(pos["x"]+50, pos["y"]+pos["height"]/2)
            page.mouse.wheel(140, -130)
            page.wait_for_timeout(240)
            state(True)
            body.evaluate("(el)=>el.scrollTop=70")
            bounds = body.bounding_box()
            page.mouse.move(bounds["x"]+5, bounds["y"]+240)
            page.mouse.wheel(0, -300)
            page.mouse.wheel(0, -120)
            page.wait_for_timeout(250)
            state(True)
            assert body.evaluate("(el)=>el.scrollTop") == 0
            grip = toggle.bounding_box()
            page.mouse.move(grip["x"]+50, grip["y"]+grip["height"]/2)
            page.mouse.wheel(0, -120)
            page.wait_for_timeout(240)
            state(False)
        assert page.locator("#hsheet").evaluate("(el)=>getComputedStyle(el).transitionDuration") == "0s"
        print(f"{'mobile' if mobile else 'desktop'}: collections gestures, keyboard and reduced motion OK")
        ctx.close()
    browser.close()
