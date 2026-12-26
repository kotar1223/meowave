"""Offline-only application smoke: personalized metadata/available collections
and explicit local Wave opt-in. All local audio is synthetic silence.
python tests/personal-collections-smoke.py DIST CHROMIUM
"""
import io,mimetypes,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='personal-mix.test'
def serve(route):
    parsed=urlparse(route.request.url)
    if parsed.hostname!=host:return route.abort()
    f=(root/(parsed.path.lstrip('/') or 'index.html')).resolve()
    if root not in f.parents or not f.is_file():return route.fulfill(status=404,body='')
    return route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def silence():
    b=io.BytesIO()
    with wave.open(b,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(bytes(8000*2*12))
    return b.getvalue()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for width,height,mobile in [(320,640,True),(390,844,True),(1366,800,False)]:
        ctx=browser.new_context(viewport={'width':width,'height':height},locale='ru-RU',service_workers='block',has_touch=mobile,reduced_motion='reduce')
        ctx.route('**/*',serve);p=ctx.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto('https://'+host+'/?mobile='+str(int(mobile)))
        p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        for _ in range(5):p.locator('#obnext').click()
        p.wait_for_selector('#ob',state='hidden')
        p.wait_for_selector('.focus-personal-empty')
        assert p.locator('#focus-collections-grid .focus-collection-card').count()==0
        assert p.evaluate("MWOwnWave.settings().mode==='meowave' && MWOwnWave.settings().sources.length===0")
        assert p.locator('#start span').last.inner_text()=='Источники волны'
        # Actual CTA is the source sheet; cannot launch local picker.
        chooser=[];p.on('filechooser',lambda e:chooser.append(e))
        p.locator('#start').click();p.wait_for_selector('#wvs[data-open=true]')
        assert not p.locator('#wave-source-local').is_checked()
        assert p.locator('#wvs-go').is_disabled()
        p.locator('#wvs-x').click();p.wait_for_selector('#wvs',state='hidden');assert not chooser
        # Simulate already saved library metadata, not a provider request.
        p.evaluate("""()=>{const t={s:'ym',id:'qa-ym',t:'Saved reference QA',a:'Studio A',d:180,fav:true,mode:'remote'};
          TRACKS.push(t); HISTORY.unshift({tr:t,at:Date.now()-9*86400000}); renderWaveHint()}""")
        p.locator('[data-personal-collection=repeat]').click()
        p.wait_for_selector('.focus-personal-listed')
        assert p.locator('[data-personal-all], [data-personal-play]').count()==0
        assert 'Saved reference QA' in p.locator('.focus-personal-listed').inner_text()
        assert not p.evaluate('S.playing')
        assert p.locator('.focus-personal-listed button').count()==0
        p.locator('[data-dcback]').click()
        p.wait_for_selector('[data-personal-collection=rediscover]')
        # Library import through actual Media tab; does not opt into local Wave.
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files([{'name':'Studio A - Familiar QA.wav','mimeType':'audio/wav','buffer':silence()},
                                {'name':'Studio B - Discovery QA.wav','mimeType':'audio/wav','buffer':silence()},
                                {'name':'Studio A - New QA.wav','mimeType':'audio/wav','buffer':silence()}])
        p.wait_for_function("TRACKS.filter(x=>x.s==='local').length===3")
        p.locator('#libbody .row').filter(has_text='Familiar QA').locator('.meta b').click()
        p.wait_for_function("S.current?.t==='Familiar QA'")
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]')
        p.locator('#fpx-like').click();p.locator('#fpclose').click()
        p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
        p.locator('[data-nav=home]').click()
        p.wait_for_selector('[data-personal-collection=discover]')
        assert p.locator('#focus-collections-grid [data-collection-tab]').count()==0
        assert p.locator('#start span').last.inner_text()=='Источники волны'
        for card in p.locator('.focus-collection-art').all():
            r=card.bounding_box();assert r and abs(r['width']-r['height'])<=1.5,r
        p.locator('[data-personal-collection=repeat]').click()
        p.wait_for_selector('[data-personal-play]')
        assert p.locator('.focus-personal-listed').count()==1
        p.locator('[data-personal-all]').click()
        p.wait_for_function("S.current?.t==='Familiar QA' && PLAYCTX.key==='x:personal:repeat' && !A.audio.paused")
        assert p.evaluate("queue.every(t=>t.s==='local')&&listFor(PLAYCTX.key).every(t=>t.s==='local')")
        p.locator('[data-dcback]').click()
        p.locator('#start').click();p.wait_for_selector('#wvs[data-open=true]')
        p.locator('#wave-source-local').set_checked(True)
        p.wait_for_function("MWOwnWave.settings().sources.includes('local')")
        assert not p.locator('#wvs-go').is_disabled()
        p.locator('#wvs-go').click()
        p.wait_for_function("PLAYCTX.key==='wave'&&S.current?.s==='local'&&S.playing")
        assert p.evaluate("new Set([S.current,...queue].map(t=>t.id)).size===[S.current,...queue].length")
        assert p.evaluate("queue.every(t=>t.s==='local')")
        p.locator('#wv-tune').click();p.locator('[data-wvk=mode][data-wvv=service]').click()
        assert p.locator('#wvs-go').is_disabled()
        assert p.evaluate("MWOwnWave.settings().mode==='service'")
        p.locator('#wvs-x').click();p.wait_for_selector('#wvs',state='hidden')
        p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        assert p.evaluate("MWOwnWave.settings().mode==='service'&&MWOwnWave.settings().sources.includes('local')")
        assert not errors,errors
        print(width,'empty honest start, metadata-only mix, real media import/favorite/collection playback, explicit opt-in, service no fallback, preferences PASS',flush=True)
        ctx.close()
    browser.close()
