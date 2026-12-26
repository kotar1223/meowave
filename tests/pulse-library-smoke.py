"""python tests/pulse-library-smoke.py DIST CHROMIUM [SCREENSHOT_DIR]
Real Meowave UI entry points in desktop/mobile browser; no external requests.
Two synthetic silent WAVs (no music, no login, no live service) test the picker.
"""
import io
import mimetypes
import sys
import wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
screens = Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if screens:
    screens.mkdir(parents=True, exist_ok=True)
android = ("Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 "
           "(KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36")

def serve(route):
    u=urlparse(route.request.url)
    if u.hostname!="meowave.test":
        route.abort()
        return
    path=(root/(u.path.lstrip("/") or "index.html")).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        route.fulfill(status=404,body="")
        return
    route.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")

def silent_wav(seconds):
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setparams((1,2,8000,0,"NONE","not compressed"))
        w.writeframes(bytes(16000*seconds))
    return buf.getvalue()

def bounds(locator,w,h,minheight=44):
    r=locator.bounding_box()
    assert r and r["x"]>=-.5 and r["y"]>=-.5 and r["x"]+r["width"]<=w+.5 and r["y"]+r["height"]<=h+.5 and r["height"]>=minheight-.5,r

def shot(page,size,name):
    if screens:
        page.screenshot(path=str(screens/f"{size}-{name}.png"),animations="disabled")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=["--no-sandbox","--mute-audio","--autoplay-policy=no-user-gesture-required"])
    for width,height,mobile in [(320,640,True),(390,844,True),(1366,768,False)]:
        opt=dict(viewport={"width":width,"height":height},reduced_motion="reduce",service_workers="block")
        if mobile:
            opt.update(user_agent=android,is_mobile=True,has_touch=True)
        ctx=browser.new_context(**opt)
        ctx.route("**/*",serve)
        page=ctx.new_page()
        page.set_default_timeout(6000)
        page.goto("https://meowave.test/"+("?mobile=1" if mobile else ""))
        page.wait_for_function("window.MW_LEGACY_READY && document.documentElement.dataset.focusReady==='true'")
        for step in range(5):
            page.wait_for_function("i=>document.querySelector('#ob').dataset.step===String(i)",arg=step)
            page.locator("#obnext").click()
        # Real disconnected source state, not a mock track or network adapter.
        page.evaluate("SERVICES.filter(x=>!x.local).forEach(x=>x.on=false); renderWaveHint()")
        page.wait_for_function("['Источники волны','Wave sources'].some(x=>document.querySelector('#start').textContent.includes(x))")
        shot(page,width,"wave-idle")
        assert page.locator("#wv-tune").is_visible() and not page.locator("#pulse-wave-settings-button").is_visible()
        assert page.locator("#focus-sources,#focus-wave-tune,#v-home [data-focus-character]").count()==0
        page.locator("#wv-tune").click()
        page.wait_for_function("document.querySelector('#wvs')?.dataset.open==='true'")
        # Every recommendation and appearance setting is reachable here.
        page.locator('#wvs [data-wvk=mode][data-wvv=service]').click()
        assert page.locator('#wvs-go').is_disabled()
        page.locator('#wvs [data-wvk=mode][data-wvv=meowave]').click()
        page.locator('#wvs [data-focus-character="100"]').click()
        assert page.locator('#wave-discovery').input_value()=='100'
        page.locator('#wvs [data-focus-character="48"]').click()
        page.locator('#wave-look-open').click()
        page.locator('#pulse-wave-settings [data-pulse-style=lines]').click()
        page.keyboard.press('Escape')
        page.wait_for_function("document.querySelector('#pulse-wave-settings-overlay').hidden && document.activeElement?.id==='wave-look-open'")
        assert page.locator('#wvs').get_attribute('data-open')=='true'
        page.keyboard.press("Escape")
        page.wait_for_function("document.querySelector('#wvs')?.dataset.open==='false' && document.activeElement?.id==='wv-tune'")
        page.locator("[data-nav=library]").click();page.locator("#libtabs [data-tab=loc]").click()
        with page.expect_file_chooser() as picker:
            page.locator("#pulse-add-files").click()
        picker.value.set_files([
            {"name":"Fixture - First.wav","mimeType":"audio/wav","buffer":silent_wav(24)},
            {"name":"Fixture - Second.wav","mimeType":"audio/wav","buffer":silent_wav(30)},
        ])
        page.wait_for_function("TRACKS.filter(x=>x.s==='local').length === 2")
        assert page.locator("#libtabs [data-tab=loc]").get_attribute("aria-selected")=="true"
        assert not page.locator("#pulse-shuffle-files").is_disabled()
        bounds(page.locator("#pulse-add-files"),width,height)
        bounds(page.locator("#pulse-shuffle-files"),width,height)
        for tab in page.locator("#libtabs button").all():
            tab.scroll_into_view_if_needed()
            bounds(tab,width,height)
        page.locator("#libtabs [data-tab=loc]").scroll_into_view_if_needed()
        first=page.locator("#libbody .row").filter(has_text="First").first
        second=page.locator("#libbody .row").filter(has_text="Second").first
        first.click()
        page.wait_for_function("S.current.t==='First' && A.audio.currentTime>.1 && !A.audio.paused")
        menu=second.locator(".pulse-row-menu")
        menu.scroll_into_view_if_needed()
        if mobile: bounds(menu,width,height)
        menu.focus()
        page.keyboard.press("Enter")
        page.wait_for_function("!!document.querySelector('.ctx [data-ctx=qnext]')")
        assert menu.get_attribute("aria-expanded")=="true"
        page.keyboard.press("Escape")
        page.wait_for_function("document.querySelector('.ctx')===null")
        assert menu.evaluate("(el)=>document.activeElement===el") and menu.get_attribute("aria-expanded")=="false"
        menu.click()
        page.locator(".ctx [data-ctx=qnext]").click()
        page.wait_for_function("queue[0]?.t==='Second' && S.current.t==='First' && S.playing")
        shot(page,width,"media-loaded")
        page.locator("#pulse-shuffle-files").click()
        page.wait_for_function("S.current.t==='Second' && A.audio.currentTime>.1")
        page.locator('[data-nav=home]').click()
        page.wait_for_function("!document.querySelector('#pulse-recent').hidden && !document.querySelector('#pulse-current-cover').hidden")
        assert page.locator("#pulse-current-cover").get_attribute("aria-label").endswith("Second")
        shot(page,width,"wave-playing")
        page.locator("#pulse-current-cover" if mobile else "#expand").click()
        page.wait_for_function("document.querySelector('#fp').dataset.open==='true'")
        if mobile:
            assert page.locator("#mfp-tabs [data-pane]").count()==3
            page.locator("#mfp-tabs [data-pane=queue]").click()
            page.wait_for_function("document.querySelector('#fpc .fpx').dataset.pane==='queue'")
            page.locator("#mfp-tabs [data-pane=player]").click()
        shot(page,width,"player")
        page.evaluate("closeFP()")
        # No clipped content at document/viewport level. Horizontal tabs may
        # of course scroll within their own dedicated strip.
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        page.locator("#hs-toggle").click()
        page.wait_for_function("document.querySelector('#hs-toggle').getAttribute('aria-expanded')==='true'")
        page.locator("#hs-toggle").click()
        page.wait_for_function("document.querySelector('#hs-toggle').getAttribute('aria-expanded')==='false'")
        print(f"PASS {width}x{height}: empty wave sources and separate media picker, tabs, files, real playback, keyboard/row menu, queue, shuffle, recent, player, collection disclosure")
        ctx.close()
    browser.close()
