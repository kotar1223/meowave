"""Offline-only UI test for Media → Recent overview. Synthetic WAVs exclusively.
Usage: python tests/recent-overview-smoke.py dist /path/to/chromium [shots]
"""
import io,mimetypes,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='recent-overview.test'
shots=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots:shots.mkdir(parents=True,exist_ok=True)
def serve(route):
    parsed=urlparse(route.request.url)
    if parsed.hostname!=host:return route.abort()
    f=(root/(parsed.path.lstrip('/') or 'index.html')).resolve()
    if root not in f.parents or not f.is_file():return route.fulfill(status=404,body='')
    return route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def silence():
    b=io.BytesIO()
    with wave.open(b,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(bytes(8000*2*45))
    return b.getvalue()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for width,height,mobile,lang in [(320,640,True,'ru'),(390,844,True,'en'),(1366,800,False,'ru')]:
        ctx=browser.new_context(viewport={'width':width,'height':height},locale=lang,reduced_motion='reduce',service_workers='block',has_touch=mobile)
        ctx.route('**/*',serve);ctx.route_web_socket('**/*',lambda ws:ws.close())
        p=ctx.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto('https://'+host+'/?mobile='+str(int(mobile)))
        p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.locator('#oblang [data-v='+lang+']').click()
        for _ in range(5):p.locator('#obnext').click()
        p.wait_for_selector('#ob',state='hidden')
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=rec]').click()
        p.wait_for_selector('.mw-recent')
        assert p.locator('.mw-recent-empty').is_visible()
        assert p.locator('.mw-recent-stat dd').all_text_contents()==['0','0','0']
        assert p.locator('.mw-recent-replay').is_hidden()
        assert p.locator('.mw-recent-reset').is_disabled()
        p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files([
            {'name':'Studio A - Recent Alpha.wav','mimeType':'audio/wav','buffer':silence()},
            {'name':'Studio B - Recent Beta.wav','mimeType':'audio/wav','buffer':silence()},
            {'name':'Studio C - Recent Gamma.wav','mimeType':'audio/wav','buffer':silence()}])
        p.wait_for_function("TRACKS.filter(x=>x.s==='local').length===3")
        p.locator('#libbody .row').filter(has_text='Recent Alpha').locator('.meta b').click()
        p.wait_for_function("HISTORY.some(x=>x.tr?.t?.includes('Alpha'))")
        p.locator('#libbody .row').filter(has_text='Recent Beta').locator('.meta b').click()
        p.wait_for_function("HISTORY.some(x=>x.tr?.t?.includes('Beta'))")
        # Give the two real local history entries known dates; remote metadata only,
        # no provider calls, server, audio, or protected files involved.
        p.evaluate("""()=>{const t=Date.now(); for(const h of HISTORY)
            h.at=t-(h.tr.t.includes('Alpha')?1:12)*86400000;
            const r={s:'ym',id:'recent-metadata-only',t:'Saved reference QA',a:'Studio D',al:'Example',mode:'remote',d:0};
            TRACKS.push(r);HISTORY.push({tr:r,at:t-2*86400000})}""")
        p.locator('#libtabs [data-tab=rec]').click()
        p.wait_for_selector('.mw-recent-list .row')
        assert p.locator('.mw-recent-stat dd').all_text_contents()==['3','3','2']
        assert p.locator('.mw-recent-list .row').count()==3
        assert p.locator('.mw-recent-replay').is_visible()
        before=p.evaluate("JSON.stringify({ctx:PLAYCTX.key,queue:queue.map(t=>t.id),hist:HISTORY.map(h=>h.tr.id)})")
        p.locator('.mw-recent-pill').nth(1).click()
        assert p.locator('.mw-recent-stat dd').all_text_contents()==['2','2','1']
        assert p.locator('.mw-recent-list .row').count()==2
        p.locator('.mw-recent-local input').check()
        assert p.locator('.mw-recent-list .row').count()==1
        assert 'Recent Alpha' in p.locator('.mw-recent-list .row .meta b').text_content(),(p.locator('.mw-recent-list').inner_text(),p.evaluate("JSON.stringify(HISTORY.map(h=>[h.tr.t,h.tr.a,h.at]))"),p.locator('.mw-recent-list .row .meta b').text_content())
        search=p.locator('.mw-recent-search')
        search.fill("studio Z")
        assert p.locator('.mw-recent-empty').is_visible()
        assert p.locator('.mw-recent-replay').is_hidden()
        search.fill("studio alpha")
        assert p.locator('.mw-recent-list .row').count()==1
        # History refresh must retain the user's input and keyboard focus.
        search.focus();p.evaluate('renderLib()')
        assert search.input_value()=="studio alpha"
        assert search.evaluate('(x)=>document.activeElement===x')
        # Locale switch in the actual settings overlay preserves the draft and results.
        other='en' if lang=='ru' else 'ru'
        p.locator('#nav-more-btn').click();p.locator('#focus-more-settings').click()
        p.locator('#settabs [data-stab=look]').click()
        p.locator('#lang [data-v='+other+']').click()
        assert p.locator('html').get_attribute('lang')==other
        p.locator('#setov-close').click()
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=rec]').click()
        assert search.input_value()=='studio alpha'
        assert p.locator('.mw-recent-head h3').text_content()==('Recently opened' if other=='en' else 'Недавно открыто')
        assert p.locator('.mw-recent-list .row').count()==1
        assert p.evaluate("JSON.stringify({ctx:PLAYCTX.key,queue:queue.map(t=>t.id),hist:HISTORY.map(h=>h.tr.id)})")==before
        p.locator('.mw-recent-reset').click()
        assert search.input_value()==''
        assert p.locator('.mw-recent-list .row').count()==3
        # Membership guard: this shortcut must never become a room broadcast.
        assert p.evaluate("()=>{SOC.room={id:'fixture-room'};renderLib();const hidden=document.querySelector('.mw-recent-replay').hidden;SOC.room=null;renderLib();return hidden}")
        # Explicit replay may change the queue, but only to actual library files.
        p.locator('.mw-recent-replay').click()
        p.wait_for_function("PLAYCTX.key==='x:recent:local'&&S.current?.s==='local'")
        assert p.evaluate("listFor(PLAYCTX.key).length===2 && listFor(PLAYCTX.key).every(t=>t.s==='local')&&queue.every(t=>t.s==='local')")
        # Automatic history-driven refresh: preserve the exact focused action
        # on the exact row; never return a keyboard user to document.body.
        alpha=p.locator('.mw-recent-list .row').filter(has_text='Recent Alpha').first
        if not mobile:
            heart=alpha.locator('button[data-fav]')
            heart.focus()
            assert p.evaluate("()=>{const old=document.activeElement;renderLib();return old===document.activeElement}")
            p.evaluate("pushHistory(TRACKS.find(t=>t.s==='local'&&t.t.includes('Gamma')))")
            assert heart.evaluate("(x)=>x===document.activeElement")
            fav=heart.get_attribute('aria-pressed')
            p.keyboard.press('Space')
            assert heart.get_attribute('aria-pressed')!=fav
        menu=alpha.locator('.pulse-row-menu')
        menu.focus()
        # Real history hook, which is also called by automatic next().
        p.evaluate("pushHistory(TRACKS.find(t=>t.s==='local'&&t.t.includes('Beta')))")
        assert menu.evaluate("(x)=>x===document.activeElement")
        if not mobile:
            artist=alpha.locator("[data-art-link]").first
            artist.focus()
            p.evaluate("pushHistory(TRACKS.find(t=>t.s==='local'&&t.t.includes('Gamma')))")
            assert artist.evaluate("(x)=>x===document.activeElement")
        # If the shared row surface exposes the new accessible play button,
        # its keyboard position survives the same refresh too.
        play=alpha.locator('button[data-row-play]')
        if play.count():
            play.focus()
            p.evaluate("pushHistory(TRACKS.find(t=>t.s==='local'&&t.t.includes('Beta')))")
            assert play.evaluate("(x)=>x===document.activeElement")
        menu.focus()
        p.evaluate("HISTORY=HISTORY.filter(h=>!h.tr?.t?.includes('Alpha'));renderLib()")
        assert search.evaluate("(x)=>x===document.activeElement")
        # No focus was stolen from the search input by a refresh.
        p.evaluate("pushHistory(TRACKS.find(t=>t.s==='local'&&t.t.includes('Alpha')))")
        assert search.evaluate("(x)=>x===document.activeElement")
        avail=p.locator('.mw-recent')
        box=avail.bounding_box();assert box and box['x']>=-1 and box['x']+box['width']<=width+1,box
        assert p.locator('.mw-recent').evaluate("(x)=>x.scrollWidth<=x.clientWidth+1")
        if shots:
            p.wait_for_timeout(4500)
            p.evaluate("document.getElementById('v-library').scrollTop=0")
            p.screenshot(path=str(shots/f'recent-{width}-{other}.png'))
        assert not errors,errors
        print(width,lang,'empty / real import / history range / query / focus / queue isolation / local replay / row keyboard focus / viewport PASS',flush=True)
        ctx.close()
    browser.close()
