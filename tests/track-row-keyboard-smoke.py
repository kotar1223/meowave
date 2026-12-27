"""Actual local library/search row and context-menu regression test.
python tests/track-row-keyboard-smoke.py DIST CHROMIUM [SCREENSHOT_DIR]
All tracks are locally generated silence. No service/login/payment traffic.
"""
import io, mimetypes, sys, wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
screens = Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if screens: screens.mkdir(parents=True,exist_ok=True)
ua = "Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36"

def serve(route):
    parsed=urlparse(route.request.url)
    if parsed.hostname!="rows.test": return route.abort()
    f=(root/(parsed.path.lstrip("/") or "index.html")).resolve()
    if not f.is_file() or root not in f.parents: return route.fulfill(status=404,body="")
    route.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")

def silent_wav():
    f=io.BytesIO()
    with wave.open(f,"wb") as w:
        w.setparams((1,2,8000,0,"NONE","not compressed"))
        w.writeframes(bytes(16000*30))
    return f.getvalue()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=["--no-sandbox","--mute-audio"])
    for width,height,mobile in ((1366,800,False),(320,640,True),(390,844,True)):
        opts=dict(viewport={"width":width,"height":height},service_workers="block",reduced_motion="reduce")
        if mobile: opts.update(is_mobile=True,has_touch=True,user_agent=ua)
        ctx=browser.new_context(**opts);ctx.route("**/*",serve);p=ctx.new_page()
        p.add_init_script('localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}))')
        p.goto("https://rows.test/?mobile="+str(int(mobile)))
        p.wait_for_selector("html[data-focus-ready=true]",state="attached")
        p.locator("[data-nav=library]").click();p.locator("#libtabs [data-tab=loc]").click()
        with p.expect_file_chooser() as picker: p.locator("#pulse-add-files").click()
        picker.value.set_files([{"name":"Fixture - Alpha.wav","mimeType":"audio/wav","buffer":silent_wav()},{"name":"Fixture - Beta.wav","mimeType":"audio/wav","buffer":silent_wav()}])
        rows=p.locator("#libbody .row")
        p.wait_for_function("document.querySelectorAll('#libbody .row').length===2")
        a=rows.filter(has_text="Alpha").first
        b=rows.filter(has_text="Beta").first
        play=a.locator("[data-row-play]")
        assert play.get_attribute("aria-label") and "Alpha" in play.get_attribute("aria-label")
        play.focus();p.keyboard.press("Enter")
        p.wait_for_function("S.current?.t==='Alpha' && S.playing && !A.audio.paused")
        assert p.evaluate("PLAYCTX.key==='loc'")
        p.wait_for_function("document.activeElement?.hasAttribute('data-row-play') && document.activeElement?.closest('.row')?.textContent.includes('Alpha')")
        # A keyboard menu opener remains the focus return target, while
        # arrow/Home/End navigation stays within the actual list of actions.
        menu=a.locator(".pulse-row-menu");menu.focus();p.keyboard.press("Enter")
        popup=p.locator('.ctx[role=menu]');popup.wait_for(state="visible")
        assert p.evaluate("document.activeElement?.dataset.ctx")== "play"
        p.keyboard.press("ArrowDown"); assert p.evaluate("document.activeElement?.dataset.ctx")=="qnext"
        p.keyboard.press("End"); assert p.evaluate("document.activeElement?.dataset.ctx")=="eq"
        p.keyboard.press("Home");assert p.evaluate("document.activeElement?.dataset.ctx")=="play"
        p.keyboard.press("Escape");popup.wait_for(state="hidden")
        assert menu.evaluate("e=>document.activeElement===e")
        assert p.evaluate("S.playing")
        if not mobile:
            menu.focus();p.keyboard.press("Enter");popup.wait_for(state="visible")
            p.keyboard.press("End")
            p.set_viewport_size({"width":320,"height":500})
            popup.wait_for(state="hidden")
            assert p.evaluate("document.activeElement?.classList.contains('pulse-row-menu')||document.activeElement?.hasAttribute('data-row-play')")
            p.set_viewport_size({"width":width,"height":height})
        p.locator("#np-open" if mobile else "#expand").click()
        p.wait_for_selector("#fp[data-open=true]")
        more=p.locator("#fpx-more");more.focus();p.keyboard.press("Enter")
        popup.wait_for(state="visible")
        assert p.evaluate("document.activeElement?.dataset.ctx")== "play"
        p.keyboard.press("Escape");popup.wait_for(state="hidden")
        assert more.evaluate("e=>document.activeElement===e")
        assert p.locator("#fp").get_attribute("data-open")=="true"
        p.locator("#fpclose").click();p.wait_for_function("document.getElementById('fp').dataset.open!=='true'")
        # Shift+F10 also works from the play cover and restores THAT focus.
        play.focus();p.keyboard.press("Shift+F10");popup.wait_for(state="visible")
        p.keyboard.press("Escape");assert play.evaluate("e=>document.activeElement===e")
        # Favorite both in the real library via the context action.
        for r in (a,b):
            r.locator(".pulse-row-menu").focus();p.keyboard.press("Enter")
            popup.locator("[data-ctx=fav]").focus();p.keyboard.press("Enter")
            popup.wait_for(state="hidden")
        assert p.evaluate("TRACKS.filter(x=>x.fav).length") == 2
        p.locator("#libtabs [data-tab=fav]").click();p.wait_for_function("S.tab==='fav'")
        # Removing the selected favorite must focus the adjacent row's menu;
        # the last removal returns to the selected library tab.
        for remaining in (1,0):
            r=rows.first
            r.locator(".pulse-row-menu").focus();p.keyboard.press("Enter")
            popup.locator("[data-ctx=fav]").focus();p.keyboard.press("Enter")
            p.wait_for_function("n=>document.querySelectorAll('#libbody .row').length===n",arg=remaining)
            if remaining:
                assert rows.first.locator(".pulse-row-menu").evaluate("e=>document.activeElement===e")
            else:
                assert p.evaluate("document.activeElement?.dataset.tab==='fav'")
        # Search local files via the real search route: buttons remain visible
        # and the heart's accessible action name updates without a rerender.
        p.locator("[data-nav=search]").click()
        q=p.locator("#q");q.fill("Alpha");q.press("Enter")
        sr=p.locator("#sres .row").filter(has_text="Alpha").first
        sr.wait_for(state="visible")
        assert sr.locator(".pulse-row-menu").is_visible()
        assert sr.locator("[data-row-play]").is_visible()
        heart=sr.locator(".heart[data-fav]")
        assert heart.is_visible()
        old=heart.get_attribute("aria-label")
        heart.focus();p.keyboard.press("Space")
        assert heart.get_attribute("aria-pressed")=="true"
        assert old!=heart.get_attribute("aria-label")
        assert heart.evaluate("e=>document.activeElement===e")
        sr.locator(".pulse-row-menu").focus();p.keyboard.press("Enter")
        popup.wait_for(state="visible")
        assert popup.evaluate("(e)=>{let r=e.getBoundingClientRect();return r.x>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1}")
        p.keyboard.press("Escape");popup.wait_for(state="hidden")
        sr.locator("[data-row-play]").focus();p.keyboard.press("Enter")
        p.wait_for_function("S.current?.t==='Alpha'&&S.playing")
        assert p.evaluate("document.querySelector('#v-search').scrollWidth<=document.querySelector('#v-search').clientWidth+1")
        for mode in ("light","dark"):
            p.evaluate("x=>setTheme(x)",mode)
            p.wait_for_timeout(350)
            if screens: p.screenshot(path=str(screens/f"{width}-search-{mode}.png"))
            if mode=="light" and mobile:
                assert p.locator("#srv-dd-btn .srv-dd-icon").evaluate("e=>getComputedStyle(e).color")!="rgb(255, 255, 255)"
                assert "active" in p.locator("#srv-dd-btn").get_attribute("aria-label")
                sr.locator(".pulse-row-menu").focus();p.keyboard.press("Enter")
                popup.wait_for(state="visible")
                assert popup.evaluate("""e=>{const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');g.fillStyle=getComputedStyle(e).backgroundColor;g.fillRect(0,0,1,1);const [r,gc,b,a]=g.getImageData(0,0,1,1).data;return r>220&&gc>220&&b>220&&a>240}""")
                if screens:p.screenshot(path=str(screens/f"{width}-popup-light.png"))
                p.keyboard.press("Escape");popup.wait_for(state="hidden")
        p.locator("[data-nav=library]").click();p.locator("#libtabs [data-tab=loc]").click();p.evaluate("setTheme('light')")
        red=p.locator("#loc-clear").evaluate("e=>getComputedStyle(e).color")
        assert red=="rgb(167, 36, 50)",red
        if screens: p.screenshot(path=str(screens/f"{width}-library-light.png"))
        print(width,"native track play, search actions, keyboard popup, favorite focus and contrast PASS",flush=True)
        ctx.close()
    browser.close()
