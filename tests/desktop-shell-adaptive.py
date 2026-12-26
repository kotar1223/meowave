"""Packaged desktop shell geometry. Test logical size and effective CSS/DPR
at fractional desktop scale; native flag is emulated, not actual Tauri.
Usage: python tests/desktop-shell-adaptive.py DIST CHROMIUM [SHOT_DIR].
All requests outside the test origin are blocked. Only a silent, private
synthetic local WAV is imported; no service, chat/account or clip fetch.
"""
import io, mimetypes, sys, wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve(); host = "desktop-shell.test"
shots = Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots: shots.mkdir(parents=True,exist_ok=True)
def serve(route):
    u=urlparse(route.request.url)
    if u.hostname!=host:return route.abort()
    f=(root/(u.path.lstrip("/") or "index.html")).resolve()
    if root not in f.parents or not f.is_file():return route.fulfill(status=404,body="")
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")

def rect(p,sel):
    return p.locator(sel).bounding_box()
def validate(p,shown=True):
    assert p.locator('html').get_attribute('data-mobile') is None
    assert p.locator('html').get_attribute('data-focus-ready')=='true'
    if p.locator('html').get_attribute('data-view')=='home':
        assert p.locator('#hero .mw-pulse-card').evaluate('e=>getComputedStyle(e).display')=='grid', 'legacy hero at compact size'
    assert p.locator('#rail [data-focus-route]').count()==4
    if p.locator('html').get_attribute('data-view')=='more':
        p.locator('#focus-more-heading').wait_for()
        assert p.locator('.focus-more-list').first.evaluate('e=>getComputedStyle(e).flexDirection')=='column'
        for row in p.locator('.focus-more-list .focus-more-row').all():
            assert row.evaluate("e=>getComputedStyle(e).display==='flex' && e.clientWidth>=e.parentElement.clientWidth-2")

    assert p.locator('#rail').evaluate('e=>getComputedStyle(e).flexDirection')=='column'
    assert p.locator('#rail>.mark').evaluate("e=>getComputedStyle(e,'::after').content")=='none'
    assert p.locator('.tb-brand b').text_content()=='meowave'
    assert p.locator('.tb-brand b').evaluate("e=>getComputedStyle(e).textTransform")=='none'

    v=rect(p,'#app');r=rect(p,'#rail');main=rect(p,'#app>.main');b=rect(p,'#app>footer.bar')
    assert abs(r['x'])<1 and r['y']<b['y'] and r['x']+r['width']<=main['x']+1,(r,main,b)
    assert b['x']>=-1 and b['x']+b['width']<=v['x']+v['width']+1
    settings=rect(p,'#focus-more-settings');assert settings and settings['y']+settings['height']<=r['y']+r['height']+1
    people=rect(p,'#focus-people-open');chats=rect(p,'#focus-comm-open')
    assert people and chats and people['x']>=chats['x']+chats['width']-1 and people['x']+people['width']<=v['width']+1
    p.wait_for_function("document.querySelector('#play .mw-player-icon use')?.getAttribute('href')===(S.playing?'#mw-player-pause':'#mw-player-play')")
    assert p.locator('#play .mw-player-icon use').get_attribute('href') in ['#mw-player-play','#mw-player-pause']
    assert p.locator('#mw-player-play path').get_attribute('fill')=='currentColor'
    assert p.locator('#play .mw-player-icon use').evaluate("e=>e.getBBox().width>0")
    t=rect(p,'#focus-side-toggle');assert t and 0<=t['x']<=v['width']-t['width']+1
    ctr=rect(p,'#app>footer.bar .ctrls');right=rect(p,'#app>footer.bar .right');np=rect(p,'#np')
    def overlaps(a,b):
        return min(a['x']+a['width'],b['x']+b['width'])-max(a['x'],b['x'])>1 and min(a['y']+a['height'],b['y']+b['height'])-max(a['y'],b['y'])>1
    for a,c in [(np,ctr),(np,right),(ctr,right)]:
        assert not overlaps(a,c),(a,c,v)
    for sel in ['#play','#prev','#next','#repeat','#shuffle','#focus-side-toggle','#expand','#mute','#eqbtn','#sp3d','#vol']:
        a=rect(p,sel);assert a and a['x']>=-1 and a['x']+a['width']<=v['width']+1 and a['y']>=b['y']-1 and a['y']+a['height']<=v['height']+1,(sel,a,b,v)
    if shown:
        p.locator('.focus-side-content').wait_for()
        a=rect(p,'#focus-desktop-aside');g=rect(p,'#focus-side-resize')
        view=rect(p,'#app>.main>.views')
        assert a and g and a['x']>=main['x'] and a['x']+a['width']<=v['width']+1 and a['y']>=main['y'] and a['y']+a['height']<=b['y']+1,(a,g,b,main)
        assert abs(a['x']-(g['x']+g['width']/2))<=2,(a,g)
        if p.locator('#app').get_attribute('data-focus-panel')=='inline':
            assert view['x']+view['width']<=a['x']+1 and view['width']>=438,(view,a)
        else:
            assert abs(view['width']-main['width'])<=1,(view,main)
    else:
        assert p.locator('#focus-desktop-aside').is_hidden() and p.locator('#focus-side-resize').is_hidden()
        assert p.locator('#focus-side-toggle').get_attribute('aria-expanded')=='false'

def fresh(browser,width,height,scale,native):
    ctx=browser.new_context(viewport={'width':round(width/scale),'height':round(height/scale)},device_scale_factor=scale,
        locale='en',service_workers='block',reduced_motion='reduce')
    ctx.route('**/*',serve);ctx.route_web_socket('**/*',lambda ws:ws.close())
    p=ctx.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    p.add_init_script('''if(!localStorage.getItem('meowave'))localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'en',theme:'dark'}));'''+
        ("window.__TAURI_INTERNALS__={};localStorage.setItem('mw.forceMobile','1');" if native else ""))
    p.goto('https://'+host+('/?mobile=1' if native else '/'))
    p.wait_for_selector('html[data-focus-ready=true]',state='attached')
    p.wait_for_selector('#app.ready')
    p.wait_for_function("document.getElementById('app').dataset.focusPanel")
    if p.locator('#app').get_attribute('data-focus-panel')=='closed':
        validate(p,False)
        # Compact first launch must not obscure the real library tab targets.
        p.locator('#rail [data-nav=library]').click()
        p.locator('#libtabs [data-tab=loc]').click()
        p.wait_for_function("S.tab==='loc'")
        p.locator('#rail [data-nav=home]').click()
        p.locator('#focus-side-toggle').click();validate(p)
        p.locator('#rail [data-nav=library]').click();p.wait_for_function("document.getElementById('app').dataset.focusPanel==='closed'")
        p.locator('#libtabs [data-tab=loc]').click()
        p.locator('#rail [data-nav=home]').click();p.locator('#focus-side-toggle').click()
        p.keyboard.press('Escape');validate(p,False);p.locator('#focus-side-toggle').click()
    validate(p)
    return ctx,p,errors

def geometry(browser):
    for w,h in [(800,500),(1024,768),(1366,800),(1920,1080)]:
        for scale in [.8,1,1.25,1.5]:
            c,p,errors=fresh(browser,w,h,scale,True)
            if shots and scale==1:p.screenshot(path=str(shots/f"desktop-{w}-{h}.png"),animations='disabled')
            assert abs(p.evaluate("window.devicePixelRatio")-scale)<.001
            # Explicit stale and URL preview flag cannot force phone UI in desktop shell.
            assert p.locator('html').get_attribute('data-shell')=='tauri'
            assert not errors,errors
            c.close();print(f'{w}x{h} at {scale*100:g}%: PASS',flush=True)
    for w,h in [(533,333),(800,500),(1366,800)]:
        c,p,errors=fresh(browser,w,h,1,False);assert not errors,errors;c.close()
        print(f'resized desktop web {w}x{h}: PASS',flush=True)

def interaction(browser):
    c,p,errors=fresh(browser,1366,800,1,True)
    p.locator('#focus-people-open').click();p.wait_for_selector('#v-people[data-comm-panel=true] .comm-guest')
    assert p.locator('#focus-people-open').get_attribute('aria-expanded')=='true'
    p.locator('#focus-comm-open').click();p.wait_for_selector('#v-chats[data-comm-panel=true]')
    assert p.locator('#focus-people-open').get_attribute('aria-expanded')=='false'
    p.locator('#comm-close').click()
    p.locator('#focus-more-settings').click();p.wait_for_selector('#setov[data-open=true]')
    p.locator('#settabs [data-stab=look]').click();p.locator('#lang [data-v=ru]').click()
    assert p.locator('#focus-people-open').get_attribute('aria-label')=='Люди'
    assert p.locator('#focus-more-settings [data-i18n]').inner_text()=='Настройки'
    p.locator('#lang [data-v=en]').click();p.locator('#setov-close').click()
    p.locator('#focus-side-toggle').click();validate(p,False)
    p.locator('#rail [data-focus-route=search]').click();validate(p,False)
    p.locator('#rail [data-focus-route=library]').click();validate(p,False)
    p.locator('#rail [data-focus-route=more]').click();validate(p,False)
    p.locator('#focus-side-toggle').click();validate(p)
    old=rect(p,'#focus-desktop-aside')['width'];g=rect(p,'#focus-side-resize')
    p.mouse.move(g['x']+g['width']/2,g['y']+20);p.mouse.down();p.mouse.move(g['x']-54,g['y']+20,steps=8);p.mouse.up()
    new=rect(p,'#focus-desktop-aside')['width'];assert new>=old+45,(old,new)
    p.locator('#focus-side-resize').focus();p.keyboard.press('ArrowLeft');kb=rect(p,'#focus-desktop-aside')['width'];assert kb==new+12
    for w,h in [(800,500),(533,333),(1024,768),(1920,1080),(1366,800)]:
        p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(120)
        if p.locator('#app').get_attribute('data-focus-panel')=='closed':
            validate(p,False);p.locator('#focus-side-toggle').click()
        validate(p)
    assert rect(p,'#focus-desktop-aside')['width']==kb,'resize changed stored preference'
    p.set_viewport_size({'width':533,'height':333});p.wait_for_timeout(120)
    p.locator('#focus-people-open').click();p.wait_for_selector('#comm-close');p.locator('#comm-close').click()
    p.set_viewport_size({'width':1366,'height':800});p.wait_for_timeout(120)
    p.reload();p.wait_for_selector('#app.ready');p.wait_for_selector('html[data-focus-ready=true]',state='attached');validate(p)
    assert rect(p,'#focus-desktop-aside')['width']==kb
    p.locator('#focus-side-toggle').click();p.reload();p.wait_for_selector('#app.ready');p.wait_for_selector('html[data-focus-ready=true]',state='attached');validate(p,False)
    p.locator('#focus-side-toggle').click();validate(p)
    # User-picked track title and current state across the four primary routes.
    p.locator('#rail [data-focus-route=home]').click();p.locator('#rail [data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
    data=io.BytesIO()
    with wave.open(data,'wb') as f:f.setparams((1,2,8000,0,'NONE',''));f.writeframes(b'\0'*(2*8000*40))
    with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
    picker.value.set_files({'name':'QA - Shell check.wav','mimeType':'audio/wav','buffer':data.getvalue()})
    p.locator('#libbody .row .meta b').first.click();p.wait_for_function("S.current?.s==='local'")
    title=p.evaluate('S.current.t')
    for route in ['home','search','library','more']:
        p.locator('#rail [data-focus-route='+route+']').click();validate(p)
        assert p.locator('.focus-side-current-copy strong').text_content()==title
    # User's short-desktop failure: real current artwork alone must not
    # consume the sidebar. Title and favorite/open controls stay inside its
    # visible rectangle at each effective scale, and Up Next stays above the
    # fold at the requested 800x500 normal scale.
    for w,h in [(1000,625),(800,500),(640,400),(533,333)]:
        p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(120)
        if p.locator('#app').get_attribute('data-focus-panel')=='closed':
            validate(p,False);p.locator('#focus-side-toggle').click()
        validate(p)
        a=rect(p,'#focus-desktop-aside');cover=rect(p,'.focus-side-cover')
        assert cover['width']<=142.5 or h>700,(w,h,cover,a)
        for sel in ['.focus-side-current-copy strong','.focus-side-like','.focus-side-expand']:
            r=rect(p,sel);assert r['y']>=a['y'] and r['y']+r['height']<=a['y']+a['height']+1,(w,h,sel,r,a)
        if h>=500:
            r=rect(p,'.focus-side-queue-head');assert r['y']+r['height']<=a['y']+a['height']+1,(w,h,r,a)
        if shots:p.screenshot(path=str(shots/f"desktop-current-{w}-{h}.png"),animations='disabled')
    p.set_viewport_size({'width':1366,'height':800});p.wait_for_timeout(120)
    p.locator('#focus-side-resize').focus();p.keyboard.press('Home');assert rect(p,'#focus-desktop-aside')['width']==224
    # Change theme and force maximally bright/dark underlying fixture. Real
    # contrast layer must be in CSS, not a special-case track or mock title.
    for theme,base in [('dark','white'),('light','black')]:
        p.evaluate("""([theme,base])=>{setTheme(theme);document.documentElement.dataset.coverbg='on';document.body.style.background=base;}""",[theme,base])
        p.wait_for_timeout(150)
        assert p.locator('#app>.main').evaluate("e=>getComputedStyle(e).backgroundColor") not in ['transparent','rgba(0, 0, 0, 0)']
        if shots:p.screenshot(path=str(shots/f'contrast-{theme}.png'),animations='disabled')
    assert not errors,errors
    c.close();print('panel toggle all routes; pointer/keyboard resize; narrowing/widening; restart; actual local metadata; theme reading layer: PASS',flush=True)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    geometry(browser)
    interaction(browser)
    browser.close()
