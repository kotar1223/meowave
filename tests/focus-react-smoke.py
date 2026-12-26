"""Focus shell E2E: python tests/focus-react-smoke.py DIST [chromium]
Only synthetic silence; all non-fixture origins are blocked before network.
The Tauri/native backend and authenticated integrations are not exercised.
"""
import io, mimetypes, sys, time, wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2] if len(sys.argv)>2 else "chromium"
mobile_ua="Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36"
origin="focus.fixture.test"
def serve(route):
    u=urlparse(route.request.url)
    if u.hostname!=origin: return route.abort()
    f=(ROOT/(u.path.lstrip("/") or "index.html")).resolve()
    if not f.is_file() or ROOT not in f.parents: return route.fulfill(status=404,body="")
    route.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")

def run(browser,w,h,mobile):
    ctx=browser.new_context(viewport={"width":w,"height":h},is_mobile=mobile,has_touch=mobile,
      user_agent=mobile_ua if mobile else None,reduced_motion="reduce",service_workers="block")
    ctx.route("**/*",serve)
    pg=ctx.new_page();pg.set_default_timeout(7000)
    errors=[]; loads=[]
    pg.on("pageerror",lambda e: errors.append(str(e)))
    pg.on("request",lambda req: loads.append(req.url))
    start=time.perf_counter()
    pg.goto("https://"+origin+("/?mobile=1" if mobile else "/?mobile=0"))
    pg.wait_for_selector('html[data-focus-ready=true]',state="attached")
    ready_ms=(time.perf_counter()-start)*1000
    assert pg.locator('.rail-group-main [data-nav]').count()==4
    assert not any('/MorePage-' in url for url in loads), "More route must be lazy"
    for i in range(5): pg.locator("#obnext").click()
    pg.wait_for_selector("#ob",state="hidden")
    pg.locator('#nav-more-btn').click()
    pg.locator('#focus-more-heading').wait_for()
    pg.wait_for_selector('#focus-more-settings')
    assert pg.locator('[data-focus-nav]').count()==6
    assert any('/MorePage-' in url for url in loads)
    for route in ["people","chats","rooms","top","profile"]:
        pg.locator('#focus-more-'+route).click()
        pg.wait_for_function("(r)=>document.documentElement.dataset.view===r",arg=route)
        assert pg.locator('#nav-more-btn').get_attribute('aria-current')=='true'
        pg.locator('#nav-more-btn').click()
    pg.locator('#focus-more-settings').click()
    pg.wait_for_selector('#setov[data-open=true]')
    pg.locator('#settabs [data-stab=look]').click()
    pg.wait_for_selector('.stab[data-stab=look][data-active=true]')
    pg.locator('#settabs [data-stab=look]').focus()
    pg.keyboard.press("Home")
    pg.wait_for_selector('#settabs [data-stab=acc][aria-selected=true]')
    # An updated Settings select opens exactly one React-owned choice sheet;
    # arrow keys move focus, do not immediately commit. Escape restores focus.
    pg.locator('#settabs [data-stab=look]').click()
    trigger=pg.locator('button[data-choice-trigger="ui-font-select"]')
    trigger.scroll_into_view_if_needed();trigger.click()
    pg.wait_for_selector('#choice-sheet[open] [role=option]')
    before=pg.locator('#ui-font-select').input_value()
    pg.keyboard.press("ArrowDown"); assert pg.locator('#ui-font-select').input_value()==before
    pg.keyboard.press("Escape");pg.wait_for_selector('#choice-sheet',state='hidden')
    assert trigger.evaluate('(e)=>document.activeElement===e')
    # Settings remains open after Escape on nested dialog, then can close.
    assert pg.locator('#setov').get_attribute('data-open')=='true'
    # The same regulation panel opened from Settings retains its nested
    # appearance dialog and restores focus in both layers.
    reg=pg.locator('#settings-wave-tune');reg.click()
    pg.locator('#wave-look-open').click()
    pg.locator('[data-pulse-style=lines]').click()
    pg.keyboard.press('Escape');pg.wait_for_function("document.querySelector('#pulse-wave-settings-overlay').hidden && document.activeElement?.id==='wave-look-open'")
    pg.keyboard.press('Escape');pg.wait_for_selector('#wvs',state='hidden')
    assert reg.evaluate('(e)=>document.activeElement===e') and pg.locator('#setov').get_attribute('data-open')=='true'
    close=pg.locator('#setov-close').first;close.click()
    pg.locator('[data-nav=library]').click()
    assert pg.locator('#libtabs button').count()==5
    pg.locator('#libtabs [data-tab=loc]').click()
    with pg.expect_file_chooser() as picker: pg.locator('#pulse-add-files').click()
    buff=io.BytesIO()
    with wave.open(buff,"wb") as wv: wv.setparams((1,2,8000,0,"NONE",""));wv.writeframes(b"\0"*8000*2*15)
    picker.value.set_files({"name":"Fixture - Focus Test.wav","mimeType":"audio/wav","buffer":buff.getvalue()})
    row=pg.locator('#libbody .row .meta b').first;row.click()
    pg.wait_for_function('S.current?.s==="local" && S.playing')
    # Search and transport remain connected across React route transitions.
    pg.locator('[data-nav=search]').click();pg.locator("#q").fill("Focus Test")
    pg.wait_for_function("document.querySelector('#sres').textContent.includes('Focus Test')")
    pg.locator('#q').blur()
    pg.locator('[data-nav=home]').click()
    if mobile:
        pg.locator('#np-open').click()
        pg.wait_for_selector('#mfp-tabs[role=tablist]'); assert pg.locator('#mfp-tabs button').count()==3
        pg.locator('#mfp-tabs [data-pane=queue]').click()
        pg.wait_for_selector('.fpx[data-layout=lyrics][data-pane=queue]')
        pg.locator('#mfp-tabs [data-pane=queue]').focus();pg.keyboard.press('Home')
        pg.wait_for_selector('.fpx[data-layout=stage]')
    else:
        pg.wait_for_selector('.focus-side-content')
        assert pg.locator('.focus-side-content').inner_text().find("Focus Test")>=0
        pg.locator('.focus-side-content button').first.click()
        pg.wait_for_selector('#fp[data-open=true]')
    assert not errors,errors
    assert pg.locator("#focus-root").count()==1
    assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
    print(f"{w}×{h}: React commit {ready_ms:.0f}ms; navigation, More 6, nested modal focus/keys, library picker/real playback/search/player, no uncaught errors")
    ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=["--no-sandbox","--mute-audio"])
    for args in [(320,640,True),(390,844,True),(1366,800,False)]: run(browser,*args)
    browser.close()
