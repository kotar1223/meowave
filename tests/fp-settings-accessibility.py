"""Offline-only keyboard/accessible-name regression through real player controls.
python tests/fp-settings-accessibility.py DIST CHROMIUM [SCREENSHOT_DIR]
"""
import io, mimetypes, sys, wave
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve(); host = "player-settings.test"
shots = Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots: shots.mkdir(parents=True, exist_ok=True)

def route(r):
    u = urlparse(r.request.url)
    if u.hostname != host: return r.abort()
    f = (root / (u.path.lstrip("/") or "index.html")).resolve()
    if not f.is_file() or root not in f.parents: return r.fulfill(status=404, body="")
    return r.fulfill(path=f, content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")

def silence():
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setparams((1,2,8000,0,"NONE","")); w.writeframes(bytes(8000*2*90))
    return out.getvalue()

def wallpaper():
    out = io.BytesIO(); im = Image.new("RGB",(48,48),"#191d23")
    ImageDraw.Draw(im).ellipse((10,10,38,38),fill="#8d949a")
    im.save(out,format="PNG"); return out.getvalue()

names = {
    "ru": {
        "dialog":"Настройки плеера", "speed":"Скорость движения", "glow":"Яркость фона",
        "blur":"Размытие фона", "size":"Размер текста песни", "lyblur":"Размывать дальние строки",
        "shrink":"Уменьшать на паузе", "beat":"Пульс под бит", "idle":"Прятать управление",
        "divider":"Линия изменения размера", "mode":"Фон плеера", "fill":"Режим караоке",
        "align":"Выравнивание текста", "cover":"Размер обложки", "wall_dim":"Затемнение",
        "wall_blur":"Размытие обоев", "choose":"Выбрать обои", "remove":"Убрать обои"
    },
    "en": {
        "dialog":"Player Settings", "speed":"Motion speed", "glow":"Background brightness",
        "blur":"Background Blur", "size":"Lyrics size", "lyblur":"Blur distant lines",
        "shrink":"Shrink when paused", "beat":"Beat pulse", "idle":"Hide controls",
        "divider":"Resize divider line", "mode":"Player Background", "fill":"Karaoke Mode",
        "align":"Lyrics alignment", "cover":"Cover size", "wall_dim":"Dim",
        "wall_blur":"Wallpaper blur", "choose":"Choose wallpaper", "remove":"Remove wallpaper"
    }
}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2],args=["--no-sandbox","--mute-audio","--autoplay-policy=no-user-gesture-required"])
    for width,height,mobile,lang,theme,motion in (
        (320,640,True,"ru","dark","reduce"), (390,844,True,"en","light","no-preference"),
        (800,500,False,"en","dark","reduce"), (1366,800,False,"ru","light","no-preference")
    ):
        ctx = browser.new_context(viewport={"width":width,"height":height}, locale=lang,
                                  color_scheme=theme, has_touch=mobile, reduced_motion=motion,
                                  service_workers="block")
        ctx.route("**/*",route); ctx.route_web_socket("**/*",lambda ws:ws.close())
        page = ctx.new_page(); page.set_default_timeout(12000); errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.add_init_script(f"""if(!localStorage.meowave)localStorage.meowave=JSON.stringify(
          {{ob:true,lang:'{lang}',theme:'{theme}',fpBgMode:'dynamic',lite:true,x:{{idle:true}}}})""")
        page.goto("https://"+host+"/?mobile="+str(int(mobile)))
        page.wait_for_selector("html[data-focus-ready=true]",state="attached")
        assert page.locator("html").get_attribute("data-theme")==theme
        page.locator("#rail [data-nav=library]").click()
        page.locator("#libtabs [data-tab=loc]").click()
        with page.expect_file_chooser() as picker: page.locator("#pulse-add-files").click()
        picker.value.set_files([{"name":"Studio - Settings fixture.wav","mimeType":"audio/wav","buffer":silence()}])
        page.wait_for_function("TRACKS.filter(t=>t.s==='local').length===1")
        page.locator("#libbody .row .meta b").first.click()
        page.wait_for_function("S.playing && S.current.s==='local' && A.audio.duration>80")
        current=page.evaluate("String(S.current.id)")
        launcher=page.locator("#np-open" if mobile else "#expand")
        launcher.click(); page.wait_for_selector("#fp[data-open=true]")
        page.wait_for_function("document.documentElement.dataset.fpcover==='1'")
        trigger=page.locator("#fp-settings-btn"); sheet=page.locator("#fp-settings-popover")
        close=page.locator("#fpset-close"); label=names[lang]
        focus_is=lambda loc:loc.evaluate("n=>document.activeElement===n")
        open_state=lambda:sheet.get_attribute("data-open")=="true"
        active=lambda:page.evaluate("document.activeElement.id")
        def open_keyboard():
            trigger.focus(); page.keyboard.press("Enter")
            page.wait_for_function("fpSettingsOpen() && document.activeElement?.id==='fpset-close'")
            assert trigger.get_attribute("aria-expanded")=="true"
            assert sheet.get_attribute("aria-modal")=="true" and page.locator("#fpc").evaluate("n=>n.inert")
            assert sheet.get_by_role("button",name=("Закрыть" if lang=="ru" else "Close"),exact=True).count()==1
            assert page.get_by_role("dialog",name=label["dialog"],exact=True).count()==1

        open_keyboard()
        # Real keyboard traversal must wrap inside the sheet in either direction.
        last=page.locator("#fp-idle-sw"); page.keyboard.press("Shift+Tab"); assert focus_is(last)
        page.keyboard.press("Tab"); assert focus_is(close)
        count=sheet.evaluate("p=>modalControls(p).filter(n=>getComputedStyle(n).visibility==='visible').length")
        for idx in range(count):
            page.keyboard.press("Tab")
            assert sheet.evaluate("n=>n.contains(document.activeElement)"),(width,idx,active())
        assert focus_is(close)
        # Read the actual accessibility tree, with translated names and grouped choices.
        for key in ("speed","glow","size"):
            assert sheet.get_by_role("slider",name=label[key],exact=True).count()==1,(width,key)
        for key in ("lyblur","shrink","beat","idle")+(("divider",) if not mobile else ()):
            assert sheet.get_by_role("button",name=label[key],exact=True).count()==1,(width,key)
        for key in ("mode","fill","align","cover"):
            assert sheet.get_by_role("group",name=label[key],exact=True).count()==1,(width,key)
        # Sliders consume arrow keys and announce displayed units, not raw storage.
        glow=sheet.get_by_role("slider",name=label["glow"],exact=True)
        glow.focus(); page.keyboard.press("ArrowRight")
        assert glow.get_attribute("aria-valuetext")=="101%"
        assert page.evaluate("S.fpGlow===101 && S.playing")
        # Escape from any input must close only this sheet, even during playback.
        page.keyboard.press("Escape")
        page.wait_for_function("!fpSettingsOpen() && document.activeElement?.id==='fp-settings-btn'")
        assert page.locator("#fp").get_attribute("data-open")=="true"
        assert sheet.evaluate("n=>n.inert") and not page.locator("#fpc").evaluate("n=>n.inert")
        assert trigger.get_attribute("aria-expanded")=="false"
        # Auto-hide is still enabled, but must not hide a keyboard-focused control.
        page.mouse.move(2,2)
        page.wait_for_timeout(3800)
        assert page.locator("#fpc").get_attribute("data-active")=="true" and focus_is(trigger)
        open_keyboard()
        # Segmented visibility updates the focusable set without hidden range inputs.
        sheet.locator("[data-bg=ambient]").click()
        blur=sheet.get_by_role("slider",name=label["blur"],exact=True)
        assert blur.count()==1 and sheet.get_by_role("slider",name=label["speed"],exact=True).count()==0
        blur.focus(); page.keyboard.press("ArrowRight"); assert blur.get_attribute("aria-valuetext")=="76px"
        # Native font choice is nested. Its Escape returns here, not to the underlying player.
        choose_font=sheet.locator("[data-choice-trigger=fp-font-select]")
        choose_font.focus(); page.keyboard.press("Enter")
        page.wait_for_selector("#choice-sheet[open]")
        page.keyboard.press("Escape")
        page.wait_for_function("!document.querySelector('#choice-sheet').open && document.activeElement?.dataset.choiceTrigger==='fp-font-select' && document.activeElement?.getAttribute('aria-expanded')==='false'")
        assert open_state()
        choose_font.focus(); page.keyboard.press("Enter"); page.wait_for_selector("#choice-sheet[open]")
        page.get_by_role("option",name="Inter Tight",exact=True).click()
        page.wait_for_function("S.ly.font==='Inter Tight' && !document.querySelector('#choice-sheet').open && document.activeElement?.dataset.choiceTrigger==='fp-font-select' && document.activeElement?.getAttribute('aria-expanded')==='false'")
        # A local test wallpaper exercises the conditional controls and focus after removal.
        wall_btn=sheet.locator("[data-bg=wallpaper]")
        # Use the visible wallpaper mode to open the real file chooser. A
        # detached native file input can be sensitive to synthetic key timing
        # immediately after a native dialog closes in a headless browser.
        with page.expect_file_chooser() as picker: wall_btn.click()
        picker.value.set_files({"name":"Settings-test.png","mimeType":"image/png","buffer":wallpaper()})
        page.wait_for_function("MWFX.wall.has() && S.fpBgMode==='wallpaper'")
        for key in ("wall_dim","wall_blur"):
            assert sheet.get_by_role("slider",name=label[key],exact=True).count()==1,(width,key)
        assert sheet.get_by_role("button",name=label["choose"],exact=True).count()==1
        dim=sheet.get_by_role("slider",name=label["wall_dim"],exact=True)
        dim.focus(); page.keyboard.press("ArrowRight"); assert dim.get_attribute("aria-valuetext")=="36%"
        remove=sheet.get_by_role("button",name=label["remove"],exact=True)
        remove.focus(); page.keyboard.press("Enter")
        page.wait_for_function("!MWFX.wall.has() && S.fpBgMode==='dynamic' && document.activeElement?.dataset.bg==='dynamic'")
        assert sheet.get_by_role("slider",name=label["wall_dim"],exact=True).count()==0
        # A switch really changes the preference without toggling playback.
        beat=sheet.get_by_role("button",name=label["beat"],exact=True); old=beat.get_attribute("aria-pressed")
        beat.focus(); page.keyboard.press("Space")
        assert beat.get_attribute("aria-pressed")!=old and page.evaluate("S.playing")
        if shots:
            beat.evaluate("n=>n.scrollIntoView({block:'center'})"); page.screenshot(path=str(shots/f"settings-{width}-{theme}-{lang}.png"))
        page.keyboard.press("Escape"); page.wait_for_function("!fpSettingsOpen() && document.activeElement?.id==='fp-settings-btn'")
        open_keyboard()
        # Open/close by pointer retains the normal modal convenience; an outside
        # click dismisses just this sheet without activating the underlying play/close controls.
        close.click(); assert not open_state() and focus_is(trigger)
        trigger.click(); assert open_state()
        if not mobile:
            page.mouse.click(10,18)  # Native window titlebar: intentionally does not dismiss.
            assert open_state()
            page.keyboard.press("Tab")
            assert focus_is(close)
        page.mouse.click(10,18 if mobile else 65)
        assert not open_state() and page.locator("#fp").get_attribute("data-open")=="true" and focus_is(trigger)
        assert page.evaluate("(id)=>S.playing && String(S.current.id)===id",current)
        # The appearance shortcut from the main Settings window lands here too.
        page.locator("#fpclose").click()
        page.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
        if mobile:
            page.locator("#focus-top-settings").click()
        else:
            page.locator("#focus-more-settings").click()
        page.wait_for_selector("#setov[data-open=true]")
        page.locator("#settabs [data-stab=look]").click()
        page.locator("#settings-fp-jump").click()
        page.wait_for_function("fpSettingsOpen() && document.activeElement?.id==='fpset-close'")
        page.keyboard.press("Escape"); assert not open_state() and focus_is(trigger)
        # The app may independently dismiss the player during a nested native choice.
        open_keyboard(); choose_font.focus(); page.keyboard.press("Enter"); page.wait_for_selector("#choice-sheet[open]")
        page.evaluate("closeFP()")
        page.wait_for_function("!document.querySelector('#choice-sheet').open && !fpSettingsOpen() && fp.dataset.open!=='true'")
        assert sheet.evaluate("n=>n.inert") and not page.locator("#fpc").evaluate("n=>n.inert")
        assert not focus_is(choose_font)
        # Ensure actual preference persistence and no unrelated playback state changes.
        page.wait_for_function("JSON.parse(localStorage.meowave).fpGlow===101")
        assert page.evaluate("(id)=>S.playing && String(S.current.id)===id",current)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1") and not errors,errors
        print(f"{width}×{height} {lang}/{theme}: controls named, modal focus/Tab/Escape, nested font, wallpaper, settings jump and playback PASS",flush=True)
        ctx.close()
    browser.close()
