"""Offline regression: fresh Full Player uses the real embedded album art; explicit OLED survives restart.
Usage: python tests/fp-background-default.py DIST CHROMIUM
"""
import mimetypes, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
host = 'fullscreen-background.test'

def serve(route):
    parsed = urlparse(route.request.url)
    if parsed.hostname != host: return route.abort()
    f = (root / (parsed.path.lstrip('/') or 'index.html')).resolve()
    if root not in f.parents or not f.is_file(): return route.fulfill(status=404, body='')
    return route.fulfill(path=f, content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')

with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
    subprocess.run([sys.executable, str(Path(__file__).with_name('local-art-fixtures.py')), td], check=True)
    b = pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for mobile in [True,False]:
        ctx = b.new_context(viewport={'width':390,'height':844} if mobile else {'width':1366,'height':800}, locale='ru-RU',service_workers='block',has_touch=mobile,is_mobile=mobile)
        ctx.route('**/*',serve)
        p = ctx.new_page(); p.set_default_timeout(10000); errors=[]; p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto('https://'+host+'/?mobile='+str(int(mobile)))
        p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        for _ in range(5): p.locator('#obnext').click()
        p.wait_for_selector('#ob',state='hidden')
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker: p.locator('#pulse-add-files').click()
        picker.value.set_files(str(Path(td)/'Diagnostic - Stripes.mp3'))
        p.wait_for_function("TRACKS.some(t=>t.s==='local' && MWLocalArt.get(t)?.startsWith('blob:'))")
        p.locator('#libbody .row').filter(has_text='Stripes').locator('.meta b').click()
        p.wait_for_function("S.current?.s==='local'")
        p.locator('#np-open' if mobile else '#expand').click()
        p.wait_for_selector('#fp[data-open=true][data-bg-mode=dynamic]')
        p.wait_for_function("""()=>{const el=document.querySelector('#fp'), canvas=el.querySelector('canvas.fp-flow'),u=MWLocalArt.get(S.current);
           return u?.startsWith('blob:') && el.querySelector('#fpbg').style.backgroundImage.includes(u) &&
           el.style.getPropertyValue('--flow-tint') && canvas && getComputedStyle(canvas).display!=='none' && getComputedStyle(canvas).visibility==='visible'}""")
        p.locator('#fp-settings-btn').click()
        assert p.locator('#fp-bg-mode-group [data-bg=dynamic]').get_attribute('aria-pressed') == 'true'
        p.locator('#fp-bg-mode-group [data-bg=black]').click()
        p.wait_for_function("""()=>document.querySelector('#fp').dataset.bgMode==='black' && getComputedStyle(document.querySelector('#fp .fp-flow')).display==='none' && JSON.parse(localStorage.meowave).fpBgMode==='black'""")
        p.reload(); p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.wait_for_function("S.fpBgMode==='black' && document.querySelector('#fp').dataset.bgMode==='black'")
        assert not errors, errors
        print(('mobile' if mobile else 'desktop')+': fresh Album, embedded artwork renders into live canvas, OLED switch and restart persistence PASS',flush=True)
        ctx.close()
    b.close()
