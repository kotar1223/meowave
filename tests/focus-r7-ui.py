"""R7 actual Noir interface: all three authored Wave styles, two real layouts,
short state-driven motion, existing local transport. Offline browser surrogate.
python tests/focus-r7-ui.py DIST CHROMIUM [SCREENSHOT_DIR]
"""
import io,mimetypes,sys,tempfile,subprocess,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='noir-focus.test';shots=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots:shots.mkdir(parents=True,exist_ok=True)
ua='Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36'

def serve(r):
    u=urlparse(r.request.url)
    if u.hostname!=host:return r.abort()
    p=(root/(u.path.lstrip('/') or 'index.html')).resolve()
    if root not in p.parents or not p.is_file():return r.fulfill(status=404,body='')
    return r.fulfill(path=p,content_type=mimetypes.guess_type(str(p))[0] or 'application/octet-stream')

def image(p,name):
    if shots:p.screenshot(path=str(shots/(name+'.png')),animations='disabled')

def rect(p,sel,w,h,minheight=44):
    b=p.locator(sel).bounding_box();assert b and b['width']>=43.5 and b['height']>=minheight-.5 and b['x']>=-1 and b['x']+b['width']<=w+1 and b['y']>=-1 and b['y']+b['height']<=h+1,(sel,b)
    return b

def current_style(p,style):p.wait_for_function("style=>document.querySelector('#hero .mw-pulse-art')?.dataset.variant===style",arg=style)

def expect_motion_off(p):
    p.wait_for_function("document.documentElement.dataset.r7Motion==='off' && !document.querySelector('[data-r7-enter],[data-r7-track]')")
    assert p.evaluate("!document.querySelector('#hero .mw-pulse-art').getAnimations({subtree:true}).some(a=>a.playState==='running')")

def layout(p,name):
    p.wait_for_function("s=>document.querySelector('#focus-collections').dataset.layout===s",arg=name)
    b=p.locator('#focus-collections-grid .focus-collection-art').first.bounding_box();assert b and abs(b['width']-b['height'])<=1.5,b
    return b['width']

with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
    subprocess.run([sys.executable,str(Path(__file__).with_name('local-art-fixtures.py')),d],check=True)
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for w,h,mobile in [(320,640,True),(390,844,True),(1366,800,False)]:
        opts=dict(viewport={'width':w,'height':h},locale='ru-RU',service_workers='block',reduced_motion='no-preference')
        if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=ua)
        ctx=browser.new_context(**opts);ctx.route('**/*',serve);p=ctx.new_page();p.set_default_timeout(7000);errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
        p.goto('https://'+host+('/?mobile=1' if mobile else '/?mobile=0'));p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        for _ in range(5):p.locator('#obnext').click()
        p.wait_for_selector('#ob',state='hidden');current_style(p,'ribbon')
        assert p.locator('#hero .mw-pulse-svg').count()==1 and p.locator('#hero .mw-pulse-drift path[fill=none]').count()==16
        assert p.locator('#hero .mw-pulse-drift path').first.evaluate("e=>getComputedStyle(e).fill==='none' && e.getBBox().width>300")
        assert p.locator('#hero .mw-pulse-art').get_attribute('data-energy')=='0.000'
        rect(p,'#start',w,h);rect(p,'#wv-tune',w,h)
        # Empty personalized collections occupy the full grid on compact phone layouts.
        if p.locator('.focus-personal-empty').count()>0:
            b=p.locator('.focus-personal-empty').bounding_box();g=p.locator('#focus-collections-grid').bounding_box()
            assert b and g and b['width']>=min(g['width'],300)-1,(b,g)
        assert p.locator('#btrack').get_attribute('role')=='slider'
        assert p.locator('#btrack').get_attribute('aria-disabled')=='true'
        image(p,f'{w}-idle')
        # Toggling layout preserves personalized collections. Seed a saved
        # reference; there is no remote request or falsely playable item.
        p.evaluate("TRACKS.push({s:'sp',id:'qa-mix',t:'Saved reference QA',a:'Studio',fav:true,d:120,mode:'remote'});renderWaveHint()")
        p.wait_for_selector('[data-personal-collection=repeat]')
        expected='compact' if mobile else 'grid';alternate='grid' if mobile else 'compact'
        a=layout(p,expected);p.locator('#focus-collections-layout').click();b=layout(p,alternate)
        assert (b>a*1.30 if mobile else b<a),[a,b]
        assert p.locator('#focus-collections-grid [data-collection-tab]').count()==0
        noart=p.locator('.focus-collection-art[data-art-count="0"]').first
        assert 'assets/collection-sleeves/' in noart.evaluate("e=>getComputedStyle(e).backgroundImage")
        image(p,f'{w}-{alternate}')
        p.locator('[data-personal-collection=repeat]').click();p.wait_for_function("S.view==='discover'");assert p.locator('[data-personal-all]').count()==0
        p.locator('[data-nav=home]').click();layout(p,alternate)
        p.locator('#focus-collections-layout').focus();p.keyboard.press('Space');layout(p,expected)
        # Settings sheet remains actual nested appearance; three explicit
        # authored variants replace paths in place, never duplicate SVG.
        p.locator('#wv-tune').click();p.locator('#wave-look-open').click()
        assert p.locator('[data-pulse-style]').count()==3
        for style in ['impulse','lines','ribbon']:
            pick=p.locator('[data-pulse-style='+style+']');pick.scroll_into_view_if_needed();rect(p,'[data-pulse-style='+style+']',w,h)
            pick.click();current_style(p,style);assert pick.get_attribute('aria-pressed')=='true' and p.locator('#hero .mw-pulse-svg').count()==1
            if style=='ribbon':assert p.locator('#hero .mw-pulse-drift path[fill=none]').count()==16
            else:assert p.locator('#hero .mw-pulse-drift path[fill=none]').count()>16
        p.keyboard.press('Escape');p.wait_for_function("document.querySelector('#pulse-wave-settings-overlay').hidden&&document.activeElement?.id==='wave-look-open'")
        p.keyboard.press('Escape');p.wait_for_selector('#wvs',state='hidden');assert p.locator('#wv-tune').evaluate('e=>document.activeElement===e')
        # Persist an explicit legacy style and chosen layout through a restart.
        p.locator('#wv-tune').click();p.locator('#wave-look-open').click();p.locator('[data-pulse-style=lines]').click();p.keyboard.press('Escape');p.keyboard.press('Escape');p.wait_for_selector('#wvs',state='hidden')
        p.locator('#focus-collections-layout').click();layout(p,alternate);p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached');current_style(p,'lines');layout(p,alternate)
        p.locator('#wv-tune').click();p.locator('#wave-look-open').click();p.locator('[data-pulse-style=ribbon]').click();p.locator('[data-pulse-color=artwork]').click();p.keyboard.press('Escape');p.keyboard.press('Escape');p.wait_for_selector('#wvs',state='hidden')
        # Real local art+files remain the source and actual mini button works.
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files([str(Path(d)/f) for f in ['Diagnostic - Stripes.mp3','Diagnostic - Front.flac','v24.mp3']]);p.wait_for_function("TRACKS.filter(t=>t.s==='local').length===3 && TRACKS.filter(t=>t.s==='local').every(t=>MWLocalArt.get(t)?.startsWith('blob:'))")
        p.locator('[data-nav=home]').click();p.locator('#wv-tune').click();p.locator('#wave-source-local').set_checked(True);p.locator('#wvs-go').click();p.wait_for_function("PLAYCTX.key==='wave'&&S.current?.s==='local'&&S.playing")
        current_style(p,'ribbon');p.wait_for_function("Number(document.querySelector('[data-palette-count]')?.dataset.paletteCount)>=3")
        image(p,f'{w}-actual-wave')
        # Both meters are focusable only with duration available. Keyboard seek uses
        # the same transport as the visible player, and updates both ARIA meters.
        p.wait_for_function("document.getElementById('btrack').getAttribute('aria-disabled')==='false'")
        p.locator('#btrack').focus();p.keyboard.press('Home')
        p.wait_for_function("Math.abs(S.pos)<1")
        duration=float(p.locator('#btrack').get_attribute('aria-valuemax'))
        if duration>6:
            p.keyboard.press('ArrowRight');p.wait_for_function("S.pos>=4")
        # Pointer cancellation must not commit the preview position.
        p.evaluate("""()=>{if(S.playing)toggle();seekSeconds(0)}""")
        p.wait_for_function("!S.playing&&S.pos<1")
        before=p.evaluate("S.pos")
        p.locator('#btrack').dispatch_event('pointerdown',{'pointerId':1,'isPrimary':True,'button':0,'clientX':p.locator('#btrack').bounding_box()['x']+p.locator('#btrack').bounding_box()['width']*.75})
        assert p.evaluate("seeking")
        p.locator('#btrack').dispatch_event('pointercancel',{'pointerId':1,'isPrimary':True,'button':0})
        assert p.evaluate("before=>Math.abs(S.pos-before)<.3&&!seeking",arg=before)
        p.evaluate("toggle()")
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]');image(p,f'{w}-player')
        p.wait_for_function("document.getElementById('fptrack').getAttribute('aria-disabled')==='false'")
        p.locator('#fptrack').focus();p.keyboard.press('Home')
        p.wait_for_function("S.pos<1")
        assert p.locator('#fptrack').get_attribute('aria-label')=='Позиция воспроизведения'

        if mobile:
            print('actual player before fade settled',p.evaluate("(()=>{let a=document.querySelector('#fp'),b=document.querySelector('#fpx-mobile-source'),c=document.querySelector('#fpx-mobile-kicker');return{opacity:getComputedStyle(a).opacity,vis:getComputedStyle(a).visibility,source:b.textContent,state:c.textContent,sourceInner:b.innerText,playing:S.playing,track:S.current?.s}})()"),flush=True)
            p.locator('#fpx-mobile-source').wait_for(state='visible',timeout=1800);p.locator('#fpx-mobile-kicker').wait_for(state='visible',timeout=1800)
            p.wait_for_function("Number(getComputedStyle(document.getElementById('fp')).opacity)>=.95 && S.current?.s==='local' && document.getElementById('fpx-mobile-source')?.innerText==='Мои файлы' && ['Сейчас играет','Пауза'].includes(document.getElementById('fpx-mobile-kicker')?.innerText)",timeout=1800)
            assert p.locator('#fpx-mobile-source').inner_text()=='Мои файлы' and p.locator('#fpx-mobile-kicker').inner_text() in ['Сейчас играет','Пауза']
            assert p.evaluate("(()=>{const a=document.querySelector('#fpclose').getBoundingClientRect(),b=document.querySelector('#fpx-mobile-context').getBoundingClientRect(),d=document.querySelector('#fpx-cover').getBoundingClientRect();return b.bottom<=d.top+1&&(a.right<=b.left+1||a.bottom<=b.top+1)&&document.getElementById('fpclose').contains(document.elementFromPoint(a.x+a.width/2,a.y+a.height/2))})()")
            p.locator('#mfp-tabs [data-pane=queue]').click();p.wait_for_function("document.querySelector('#fpc .fpx').dataset.pane==='queue'");p.locator('#mfp-tabs [data-pane=queue]').click()
        p.locator('#fpclose').click();p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
        # Rapid navigation remains immediate; visual entrance cues can't
        # appear on stale views. Explicit user gates cancel all new motion.
        p.locator('[data-nav=search]').click();p.locator('[data-nav=library]').click();p.wait_for_function("S.view==='library' && !document.querySelector('#v-search[data-r7-enter]')")
        p.emulate_media(reduced_motion='reduce');p.locator('[data-nav=home]').click();expect_motion_off(p)
        p.emulate_media(reduced_motion='no-preference');p.wait_for_selector('html[data-r7-motion=on]',state='attached')
        p.evaluate('S.lite=true;applyLite()');expect_motion_off(p);p.evaluate('S.lite=false;applyLite()');p.wait_for_selector('html[data-r7-motion=on]',state='attached')
        p.evaluate('setRender(false)');expect_motion_off(p);p.evaluate('setRender(true)');p.wait_for_selector('html[data-r7-motion=on]',state='attached')
        p.evaluate('MWAura.set("off")');expect_motion_off(p);p.evaluate('MWAura.set("impulse")');p.wait_for_selector('html[data-r7-motion=on]',state='attached')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1') and not errs,errs
        print(w,'Ribbon fallback & all 3 style prefs, actual square compact/grid+routes+reload, local art/playing/palette/player, motion gates & rapid routes PASS',flush=True);ctx.close()
    browser.close()
