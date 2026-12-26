"""Simulate an unavailable optional React entry chunk, via normal app controls.
python tests/focus-degraded-shell.py dist /path/to/chromium"""
import mimetypes,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path(sys.argv[1]).resolve();host='focus-degraded.test'
def serve(route):
    url=urlparse(route.request.url)
    if url.hostname!=host:return route.abort()
    f=(base/(url.path.lstrip('/') or 'index.html')).resolve()
    if (f.name.startswith('entry-') and f.suffix=='.js'):return route.abort()
    if not f.is_file() or base not in f.parents:return route.fulfill(status=404,body='')
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
with sync_playwright() as pw:
    for m in [True,False]:
        browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox'])
        page=browser.new_page(viewport={'width':390 if m else 1280,'height':844});page.route('**/*',serve)
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto('https://'+host+'/?mobile='+str(int(m)))
        page.wait_for_selector('html[data-focus-fallback=true]',state='attached')
        assert page.locator('#rail').get_attribute('data-focus-react') is None
        for _ in range(5):page.locator('#obnext').click()
        page.locator('#nav-more-btn').click();page.locator('[data-focus-basic-route=settings]').click()
        page.wait_for_selector('#setov[data-open=true]');page.locator('#settabs [data-stab=look]').click()
        trigger=page.locator('button[data-choice-trigger="ui-font-select"]');trigger.click()
        page.wait_for_selector('#choice-sheet[open]');page.keyboard.press('Escape')
        page.locator('#setov-close').click();page.locator('[data-nav=library]').click()
        page.wait_for_selector('#libtabs');assert len(errors)==0,errors
        print('basic shell + real menu + classic choice + Settings/Media passed:', 'mobile' if m else 'desktop')
        browser.close()
