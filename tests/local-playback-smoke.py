"""python tests/local-playback-smoke.py DIST CHROMIUM
Exercise the built app's Android picker and HTML media engine. No accounts,
network services or song files are used. The WAV fixture is generated silence.
"""
import io
import mimetypes
import sys
import wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
wave_bytes = io.BytesIO()
with wave.open(wave_bytes, "wb") as w:
    w.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
    w.writeframes(bytes(8000 * 2 * 18))

def serve(route):
    u = urlparse(route.request.url)
    # Block all external requests, including app startup fonts and services.
    if u.hostname != "meowave.test":
        route.abort()
        return
    path = (root / (u.path.lstrip("/") or "index.html")).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        route.fulfill(status=404, body="")
        return
    route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2], args=[
        "--no-sandbox", "--mute-audio", "--autoplay-policy=no-user-gesture-required"
    ])
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                              has_touch=True, reduced_motion="reduce", service_workers="block")
    ctx.route("**/*", serve)
    page = ctx.new_page()
    page.set_default_timeout(6000)
    page.goto("https://meowave.test/?mobile=1")
    page.wait_for_function("window.MW_LEGACY_READY")
    for step in range(5):
        page.wait_for_function("s=>document.querySelector('#ob').dataset.step === String(s)", arg=step)
        page.locator("#obnext").click()
    page.locator('[data-nav=library]').click()
    page.locator('#libtabs [data-tab=loc]').click()

    def pick(name, data):
        with page.expect_file_chooser() as picker:
            page.locator("#loc-add").click()
        picker.value.set_files({"name": name, "mimeType": "audio/wav", "buffer": data})
        page.locator("#libbody .row").filter(has_text=name[:-4]).first.click()

    pick("Fixture one.wav", wave_bytes.getvalue())
    page.wait_for_function("A.audio.duration > 17 && A.audio.currentTime > .1 && !A.audio.paused")
    shared = page.evaluate("A.audio.currentSrc")
    assert shared.startswith("blob:"), shared
    page.evaluate("load(S.current, true, 4)")
    page.wait_for_function("A.audio.currentTime >= 4 && !A.audio.paused && !A.audio.error")
    assert page.evaluate("A.audio.currentSrc") == shared, "retry changed the opaque object URL"
    page.evaluate("load(S.current, false, 7)")
    page.wait_for_function("A.audio.currentTime >= 6.9 && A.audio.paused && !A.audio.error")
    print("PASS: file picker → playback → reload at 4s → paused resume point at 7s")

    page.evaluate("""() => {
        window.calls = {fallback:0, probe:0, search:0, notices:[]};
        const originalToast = toast;
        toast = (msg, ...args) => { calls.notices.push(msg); return originalToast(msg,...args); };
        const fallback = fallbackResolveTrack;
        fallbackResolveTrack = (...args) => { calls.fallback++; return fallback(...args); };
        probeStream = async () => { calls.probe++; return {ok:false,why:"blocked in test"}; };
        searchRemote = async () => { calls.search++; return []; };
    }""")
    pick("Private broken file.wav", b"not an audio resource")
    page.wait_for_function("calls.notices.includes(t('loc.repick')) && !S.playing && A.audio.paused")
    calls = page.evaluate("calls")
    assert [calls[k] for k in ("fallback", "probe", "search")] == [0, 0, 0], calls
    assert page.evaluate("S.current.t") == "Private broken file"
    # Direct/manual recovery must also stop before constructing a remote search.
    assert page.evaluate("() => fallbackResolveTrack(S.current, true)") is False
    assert page.evaluate("fallbackResolving") is None
    assert page.evaluate("calls.search") == 0
    print("PASS: corrupt file remains selected; clear error, stopped player, no automatic online rescue")
    browser.close()
