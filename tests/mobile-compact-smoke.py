"""Run: python tests/mobile-compact-smoke.py DIST CHROMIUM [SCREENSHOT_DIR]."""
import io
import mimetypes
import sys
import wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
destination = Path(sys.argv[3]) if len(sys.argv) > 3 else None
if destination:
    destination.mkdir(parents=True, exist_ok=True)
android = ("Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36"
           " (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36")

def serve(route):
    url = urlparse(route.request.url)
    if url.hostname != "meowave.test":
        route.abort()
        return
    path = (root / (url.path.lstrip("/") or "index.html")).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        route.fulfill(status=404, body="")
        return
    route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")

def picture(page, size, state):
    if destination:
        page.screenshot(path=str(destination / f"{size}-{state}.png"), animations="disabled")

def fits(page, selector, target=44, count=None):
    nodes=page.locator(selector)
    rectangles=nodes.evaluate_all("""
        es=>es.map(e=>{const r=e.getBoundingClientRect();
           return [r.left,r.right,r.top,r.bottom,innerWidth,innerHeight,e.textContent.trim()]})
    """)
    assert count is None or len(rectangles) == count, (selector, rectangles)
    assert rectangles, selector
    for l,r,t,b,w,h,label in rectangles:
        assert l>=-1 and r<=w+1 and t>=-1 and b<=h+1 and b-t>=target-.5, (selector, label,[l,r,t,b,w,h])

wavefile=io.BytesIO()
with wave.open(wavefile,"wb") as w:
    w.setparams((1,2,8000,0,"NONE","not compressed"))
    w.writeframes(bytes(8000*2*12))

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=["--no-sandbox","--mute-audio"])
    for width,height in [(320,640),(390,844)]:
        ctx=browser.new_context(viewport={"width":width,"height":height},is_mobile=True,has_touch=True,
                                user_agent=android,reduced_motion="reduce",service_workers="block")
        ctx.route("**/*",serve)
        page=ctx.new_page()
        page.set_default_timeout(3700)
        errs=[]
        page.on("pageerror",lambda e:errs.append(str(e)))
        page.goto("https://meowave.test/?mobile=1")
        page.wait_for_function("window.MW_LEGACY_READY && document.documentElement.dataset.mobile==='android' && document.documentElement.dataset.focusReady==='true'")
        for step in (0,1,2,3,4):
            page.wait_for_function("(i)=>document.querySelector('#ob').dataset.step===String(i)",arg=step)
            fits(page,"#obnext",count=1)
            picture(page,width,f"onboarding-{step}")
            page.locator("#obnext").click()
        page.wait_for_function("document.querySelector('#ob').hidden")
        fits(page,"#start,#wv-tune,#focus-top-search,#focus-top-settings",target=40,count=4)
        fits(page,".rail-group-main .navbtn",count=4)
        assert page.locator("#focus-collections-grid .focus-collection-card").count()==4
        picture(page,width,"home")
        page.locator('[data-nav=library]').click()
        tabs=page.locator("#libtabs button")
        assert tabs.count()==5
        for tab in tabs.all():
            tab.scroll_into_view_if_needed()
            r=tab.bounding_box()
            assert r and r["height"]>=44 and r["x"]>=-1 and r["x"]+r["width"]<=width+1,r
        page.locator("#libtabs [data-tab=loc]").scroll_into_view_if_needed()
        page.locator("#libtabs [data-tab=loc]").click()
        with page.expect_file_chooser() as picker:
            page.locator("#pulse-add-files").click()
        picker.value.set_files({"name":"Macondo - Mobile smoke.wav","mimeType":"audio/wav","buffer":wavefile.getvalue()})
        page.locator("#libbody .row").first.click()
        picture(page,width,"library")
        page.locator('[data-nav=search]').click()
        fits(page,"#q,#srv-dd-btn",target=40,count=2)
        page.locator("#q").fill("Macondo")
        page.wait_for_function("document.querySelector('#sres').textContent.includes('Mobile smoke')")
        fits(page,"#search-clear",count=1)
        picture(page,width,"search")
        page.locator("#search-clear").click()
        page.locator("#q").blur()
        page.evaluate("openFP()")
        page.wait_for_function("document.querySelector('#fp').dataset.open==='true'")
        fits(page,".fpx-transport button",count=5)
        fits(page,"#mfp-tabs button",count=2)
        picture(page,width,"player")
        page.locator("#mfp-tabs [data-pane=queue]").click()
        fits(page,".fpx-transport button:visible",count=1)
        fits(page,"#mfp-tabs button",count=2)
        assert page.locator("#fpx-pane-close").is_visible()
        page.locator("#fpx-pane-close").click()
        fits(page,".fpx-transport button:visible",count=5)
        page.evaluate("closeFP()")
        page.locator("#nav-more-btn").click()
        page.locator('#v-more [data-focus-nav=settings]').wait_for(state='visible')
        assert page.locator('#v-more [data-focus-nav]').count()==6
        page.locator('#v-more [data-focus-nav=settings]').click()
        settings_tabs=page.locator("#settabs button")
        assert settings_tabs.count()==8
        for tab in settings_tabs.all():
            tab.scroll_into_view_if_needed()
            r=tab.bounding_box()
            assert r and r["height"]>=43.5 and r["x"]>=-1 and r["x"]+r["width"]<=width+1,r
        page.locator('#settabs [data-stab=sound]').click()
        assert page.locator('#setov-title').inner_text() in ("Звук","Sound")
        picture(page,width,"settings")
        assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
        assert not errs, errs
        print(f"Android viewport {width}×{height}: onboarding 5/5, home, library, search, player/queue, settings and touch targets OK")
        ctx.close()
    browser.close()
