"""Offline R5 collections: natural page scrolling, square cards and real tabs.
python tests/collections-scroll-smoke.py DIST CHROMIUM
All audio and artwork are locally generated diagnostics, no external traffic.
"""
import io,mimetypes,sys,tempfile,subprocess,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='collections-focus.test'

def serve(route):
    url=urlparse(route.request.url)
    if url.hostname!=host:return route.abort()
    f=(root/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or root not in f.parents:return route.fulfill(status=404,body='')
    return route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')

def swipe(cdp,x,y,dy):
    pt=lambda v:[{'x':x,'y':v,'id':0}]
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':pt(y)})
    for i in [0.25,.5,.75,1]:cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':pt(y+dy*i)})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})

def count(p,tab,n):
    p.wait_for_function("([tab,n])=>document.querySelector(`[data-collection-tab=${tab}] small`)?.textContent.includes(String(n))",arg=[tab,n])

with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
    subprocess.run([sys.executable,str(Path(__file__).with_name('local-art-fixtures.py')),d],check=True)
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for width,height,mobile in [(320,640,True),(390,844,True),(1366,800,False)]:
        ctx=browser.new_context(viewport={'width':width,'height':height},has_touch=mobile,reduced_motion='reduce',service_workers='block')
        ctx.route('**/*',serve);p=ctx.new_page();p.set_default_timeout(6500);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto('https://'+host+('/?mobile=1' if mobile else '/'));p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        for _ in range(5):p.locator('#obnext').click()
        p.wait_for_selector('#focus-collections-grid .focus-collection-card')
        assert p.locator('#focus-collections-grid .focus-collection-card').count()==4
        for item in p.locator('#focus-collections-grid .focus-collection-art').all():
            b=item.bounding_box();assert b and abs(b['width']-b['height'])<=1.5,b
        p.wait_for_function("document.querySelector('#focus-wave-next').hidden")
        flow=p.locator('.pulse-home-scroll'); disclosure=p.locator('#hs-toggle')
        assert disclosure.get_attribute('aria-expanded')=='false' and p.locator('#hs-content').is_hidden()
        # Ordinary vertical scrolling must not reveal/close a hidden overlay.
        if mobile:
            b=flow.bounding_box();swipe(ctx.new_cdp_session(p),b['x']+8,b['y']+b['height']*.85,-120)
            p.wait_for_timeout(200)
        else:
            flow.hover();p.mouse.wheel(0,200);p.wait_for_timeout(150)
        assert disclosure.get_attribute('aria-expanded')=='false'
        assert not p.evaluate('document.documentElement.hasAttribute("data-hs")')
        disclosure.scroll_into_view_if_needed();disclosure.focus();p.keyboard.press('Enter')
        p.wait_for_selector('#hs-content',state='visible')
        assert 'недоступны' in p.locator('#hs-body').inner_text().lower() and p.locator('#hs-tabs button').count()==0
        assert p.locator('#hsheet').evaluate("el=>getComputedStyle(el).position!=='absolute' && getComputedStyle(el).transform==='none'")
        p.keyboard.press('Space');assert p.locator('#hs-content').is_hidden()
        # All groups reach actual existing Media tabs, not mocked fake pages.
        for tab in ['fav','rec','loc','pl']:
            p.locator('[data-collection-tab='+tab+']').click();p.wait_for_function("S.view==='library' && S.tab===\""+tab+"\"")
            p.locator('[data-nav=home]').click()
        p.locator('[data-collection-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files([str(Path(d)/f) for f in ['Diagnostic - Stripes.mp3','Diagnostic - Front.flac','v24.mp3','plain.mp3']])
        p.wait_for_function("document.querySelectorAll('#libbody .row .art[style*=\"blob:\"]').length===3")
        # Actual Favorite and playback history are updated by the normal handlers.
        row=p.locator('#libbody .row').filter(has_text='Stripes');row.locator('.meta b').click()
        p.wait_for_function('S.current?.t==="Stripes" && S.playing')
        p.locator('[data-nav=home]').click()
        p.locator('#pulse-current-cover' if mobile else '#expand').click();p.wait_for_selector('#fpx-like')
        p.locator('#fpx-like').click();p.keyboard.press('Escape')
        p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
        count(p,'fav',1);count(p,'rec',1);count(p,'loc',4)
        for tab,n in [('loc',3),('fav',1),('rec',1)]:
            p.wait_for_function("([tab,n])=>document.querySelector(`[data-collection-tab=${tab}] [data-art-count=\"${n}\"]`)!=null",arg=[tab,n])
            assert p.locator('[data-collection-tab='+tab+'] .focus-collection-mosaic img').count()==n
        p.locator('[data-collection-tab=pl]').click();p.locator('#plnew').click();p.locator('#modal-input').fill('Локальная подборка QA');p.locator('#modal-ok').click()
        p.wait_for_function('PLAYLISTS.some(p=>p.name==="Локальная подборка QA")')
        p.locator('[data-nav=home]').click();count(p,'pl',1)
        assert p.evaluate("!Object.keys(localStorage).some(k=>localStorage.getItem(k)?.includes(document.querySelector('[data-collection-tab=loc] img').src))")
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1') and not errors,errors
        print(width,'square real library cards, normal scroll, provider disclosure blocked, real file import/art/favorite/history/playlist, no persisted art: PASS')
        ctx.close()
    # Separate inert mocked native bridge proves enabling legacy search flags cannot
    # call an unsupported provider home/open endpoint from the disclosure.
    ctx=browser.new_context(viewport={'width':1366,'height':800},service_workers='block');ctx.route('**/*',serve)
    p=ctx.new_page();p.add_init_script("""localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'ru',lite:true}));window.fixtureCalls=[];window.__TAURI__={core:{invoke:async(cmd,q)=>{fixtureCalls.push(cmd);if(cmd==='stream_info')return {port:18921};if(cmd==='audio_caps')return {ok:false};if(cmd==='list_connected_services')return [];return null}},event:{listen:async()=>()=>{}}};""")
    p.goto('https://'+host+'/');p.wait_for_selector('html[data-focus-ready=true]',state='attached')
    p.evaluate("SERVICES.filter(s=>!s.local).forEach(s=>s.on=true);renderSrv()")
    p.locator('#hs-toggle').click();assert 'недоступны' in p.locator('#hs-body').inner_text().lower()
    assert p.evaluate('!fixtureCalls.some(x=>x==="feeds_home"||x==="feeds_open")')
    print('Legacy provider search flags cannot trigger collection feed endpoints: PASS');browser.close()
