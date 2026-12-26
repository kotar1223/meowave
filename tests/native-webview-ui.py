"""R6 Android-specific frontend regression under Chromium, NOT a real APK.
Usage: python tests/native-webview-ui.py DIST CHROMIUM
Uses an Android WebView-shaped UA and simulated native orientation/visibility
signals, actual local UI and original generated silence. No external traffic.
"""
import io,math,mimetypes,re,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='android-shell.test'
ua='Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A.241005.015; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36'
entry=re.search(r'<script[^>]+type="module"[^>]+src="([^"]+)"', (root/'index.html').read_text()).group(1).lstrip('./')
PULSE='#hero .mw-pulse-art'

def serve(route,blocked=()):
    url=urlparse(route.request.url);path=url.path.lstrip('/') or 'index.html'
    if url.hostname!=host or path in blocked:return route.abort()
    f=(root/path).resolve()
    if not f.is_file() or root not in f.parents:return route.fulfill(status=404,body='')
    return route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')

def context(browser,blocked=(),pref=None):
    ctx=browser.new_context(viewport={'width':390,'height':844},screen={'width':390,'height':844},is_mobile=True,has_touch=True,user_agent=ua,reduced_motion='no-preference',service_workers='block')
    # Mark only the real shell detection interface; no real native bridge or
    # private account is supplied. Exercise the troublesome rounded resources.
    script="""window.__TAURI_INTERNALS__={};window.fixtureOrientation='portrait-primary';
        Object.defineProperty(screen.orientation,'type',{get:()=>window.fixtureOrientation});
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>2});Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
        localStorage.setItem('mw.forceMobile','0');localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'ru',lite:false}));"""
    if pref:script+=f"localStorage.setItem('mw.library.preferred.v1','{pref}');"
    ctx.add_init_script(script);ctx.route('**/*',lambda r:serve(r,blocked));return ctx

def boot(ctx):
    p=ctx.new_page();p.set_default_timeout(7000);errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.goto('https://'+host+'/');return p,errs

def motion(p,on,reason=None):
    p.wait_for_function("([sel,on,r])=>{const el=document.querySelector(sel);return el?.dataset.motion===on&&(!r||el.dataset.motionReason===r)}",arg=[PULSE,'on' if on else 'off',reason]);

def tab(p,name):p.wait_for_function('t=>S.view==="library"&&S.tab===t',arg=name)

def wav():
    out=io.BytesIO()
    with wave.open(out,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(b'\0'*8000*2*45)
    return out.getvalue()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    ctx=context(browser);p,errs=boot(ctx);p.wait_for_selector('html[data-focus-ready=true]',state='attached');p.wait_for_selector('html[data-focus-core=ready]',state='attached')
    assert p.evaluate("document.documentElement.dataset.mobile==='android'&&document.documentElement.dataset.shell==='tauri'&&document.documentElement.dataset.orient==='port'&&innerWidth===390")
    assert p.evaluate("document.querySelector('meta[name=viewport]').compareDocumentPosition(document.querySelector('script[src*=boot]'))&Node.DOCUMENT_POSITION_FOLLOWING")
    assert p.locator('#focus-compat-alert').count()==0
    assert p.locator('#app[data-player-empty=true]>.bar').is_hidden()
    # Real bounded rendering on the small-resource report. A change in the animated
    # optical intensity is measured, not just an assertion of a data flag.
    motion(p,True,'low');assert p.locator(PULSE).get_attribute('data-static')=='false'
    values=[];paths=[]
    for _ in range(7):
        values.append(float(p.locator(PULSE+' .mw-pulse-drift-1').evaluate('n=>getComputedStyle(n).opacity')))
        paths.append(p.locator(PULSE+' .mw-pulse-drift-2 path').first.get_attribute('d'))
        p.wait_for_timeout(480)
    assert len(set(paths))>=4 and max(values)-min(values)>.025,values
    rate=p.locator(PULSE+' .mw-pulse-drift-2 path').first.evaluate("""e=>new Promise(resolve=>{
      let n=0;const m=new MutationObserver(records=>{n+=records.length});m.observe(e,{attributes:true,attributeFilter:['d']});
      setTimeout(()=>{m.disconnect();resolve(n/1.2)},1200);
    })""")
    assert 5<=rate<=19,rate
    assert p.locator(PULSE).get_attribute('data-energy')=='0.000' and p.locator(PULSE).get_attribute('data-meter-source')=='none'
    assert p.locator(PULSE+' svg stop').first.get_attribute('stop-color')=='#fff'
    # The real native draw gate must stop/resume independently of focus.
    p.evaluate('setRender(false)');motion(p,False,'hidden');p.evaluate('setRender(true)');motion(p,True,'low')
    p.emulate_media(reduced_motion='reduce');motion(p,False,'reduced');assert p.locator(PULSE).get_attribute('data-static')=='true'
    p.emulate_media(reduced_motion='no-preference');motion(p,True,'low')
    p.evaluate('S.lite=true;applyLite()');motion(p,False,'lite');p.evaluate('S.lite=false;applyLite()');motion(p,True,'low')
    p.evaluate('MWAura.set("off")');motion(p,False,'background');p.evaluate('MWAura.set("impulse")');motion(p,True,'low')
    p.locator('#wv-tune').click();p.locator('#wave-look-open').click();assert 'мерцание' in p.locator('.pulse-motion-note').inner_text().lower();p.keyboard.press('Escape');p.keyboard.press('Escape');p.wait_for_selector('#wvs',state='hidden')
    print('Android-shaped startup: real shimmer intensity delta',round(max(values)-min(values),3),'at path updates/s',rate,'; explicit reduce/lite/off and native draw events PASS')
    # Native screen stays portrait even when IME makes the visible viewport
    # shorter than its width; a genuine physical rotation still works.
    p.locator('[data-nav=search]').click();p.locator('#q').focus();p.set_viewport_size({'width':390,'height':280})
    p.wait_for_selector('html[data-keyboard-open=true][data-orient=port]',state='attached')
    assert abs(float(p.evaluate("parseFloat(document.documentElement.style.getPropertyValue('--mw-viewport-height'))"))-280)<3
    p.locator('#q').blur();p.set_viewport_size({'width':390,'height':844});p.wait_for_function("!document.documentElement.hasAttribute('data-keyboard-open')")
    p.evaluate("fixtureOrientation='landscape-primary'");p.set_viewport_size({'width':844,'height':390});p.wait_for_selector('html[data-orient=land]',state='attached')
    p.evaluate("fixtureOrientation='portrait-primary'");p.set_viewport_size({'width':390,'height':844});p.wait_for_selector('html[data-orient=port]',state='attached')
    print('Keyboard-height vs actual screen rotation: PASS')
    # Existing source chips: synthetic search flags only, all external
    # requests blocked. Repaint due to a provider/state update must not reset
    # the user's horizontal list or clip the actual selected source.
    p.evaluate("SERVICES.forEach(s=>{s.on=true;s.conn=true});renderSrv()")
    chips=p.locator('#s-scope [data-scope]');assert chips.count()>=5
    chips.last.click();p.wait_for_function("(()=>{const list=document.querySelector('#s-scope'),b=list?.querySelector('[aria-pressed=true]');if(!b)return false;const a=list.getBoundingClientRect(),r=b.getBoundingClientRect();return r.left>=a.left-1&&r.right<=a.right+1})()")
    left=p.locator('#s-scope').evaluate('n=>n.scrollLeft');p.evaluate('renderSrv()');p.wait_for_timeout(170)
    assert left>0 and abs(p.locator('#s-scope').evaluate('n=>n.scrollLeft')-left)<2
    print('Real selected search source remains fully visible across metadata repaint: PASS')
    # Default/fresh order and explicit preference persist. After personalized
    # collections replaced library shortcuts, opening Files via Media is an
    # explicit tab choice (not a temporary collection-route transition).
    assert p.locator('#libtabs [data-tab]').evaluate_all('es=>es.map(e=>e.dataset.tab)')==['fav','pl','rec','loc','art']
    p.locator('[data-nav=library]').click();tab(p,'fav');p.locator('#libtabs [data-tab=rec]').click();tab(p,'rec')
    assert p.evaluate("localStorage.getItem('mw.library.preferred.v1')")=='rec'
    p.locator('[data-nav=home]').click();p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click();tab(p,'loc')
    with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
    picker.value.set_files([{'name':'QA - Android silence.wav','mimeType':'audio/wav','buffer':wav()},{'name':'QA - Second silence.wav','mimeType':'audio/wav','buffer':wav()}]);tab(p,'loc')
    p.locator('#libbody .row').filter(has_text='Android silence').locator('.meta b').click();p.wait_for_function('S.current.s==="local"&&S.playing')
    p.locator('#libbody .row').filter(has_text='Second silence').locator('.pulse-row-menu').click();p.locator('.ctx [data-ctx=qnext]').click()
    p.wait_for_function('queue[0]?.t==="Second silence"')
    assert p.evaluate("localStorage.getItem('mw.library.preferred.v1')")=='loc'
    assert p.locator('#app[data-player-empty=false]>.bar').is_visible() and p.locator('#expand').is_hidden()
    mini=p.locator('#np-open');assert mini.bounding_box()['height']>=43.5
    mini.locator('.art').tap();p.wait_for_selector('#fp[data-open=true]');p.locator('#fpclose').tap();p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
    mini.locator('.meta b').tap();p.wait_for_selector('#fp[data-open=true]');p.locator('#fpclose').tap()
    mini.focus();p.keyboard.press('Enter');p.wait_for_function("document.querySelector('#fp').dataset.open==='true'&&document.activeElement?.id==='fpclose'");p.keyboard.press('Enter')
    p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'&&document.activeElement?.id==='np-open'")
    cdp=ctx.new_cdp_session(p)
    def gesture(dx,dy):
        b=mini.bounding_box();x,y=b['x']+b['width']*.60,b['y']+b['height']*.5
        touch=lambda f:[{'x':x+dx*f,'y':y+dy*f,'id':0}]
        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':touch(0)})
        # Deliver a human-paced gesture across compositor frames; CDP can
        # otherwise coalesce four consecutive moves into the following end.
        for f in (.125,.25,.375,.5,.625,.75,.875,1):
            cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':touch(f)});p.wait_for_timeout(18)
        cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    gesture(0,-96);p.wait_for_selector('#fp[data-open=true]');p.wait_for_timeout(500);p.locator('#fpclose').tap();p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'");p.wait_for_timeout(500)
    first=p.evaluate('String(S.current.id)');head=p.evaluate('String(queue[0]?.id)');assert head!='undefined';gesture(-92,0)
    p.wait_for_function('([before,next])=>String(S.current.id)!==before&&String(S.current.id)===next',arg=[first,head])
    assert p.locator('#fp').get_attribute('data-open')!='true' and p.evaluate('S.playing')
    print('Actual cover+title taps, keyboard focus roundtrip, one vertical open and horizontal skip, no duplicate expand button: PASS')
    p.locator('[data-nav=home]').click();assert p.locator('#focus-collections-grid [data-collection-tab]').count()==0
    p.locator('[data-nav=library]').click();tab(p,'loc');p.locator('#libtabs [data-tab=rec]').click();tab(p,'rec')
    p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached');p.locator('[data-nav=library]').click();tab(p,'rec')
    p.locator('[data-nav=home]').click();p.locator('#wv-tune').click();p.locator('[data-wvk=mode][data-wvv=service]').click();assert p.locator('#wvs-go').is_disabled()
    assert 'недоступно' in p.locator('#wave-runtime-status').inner_text().lower()
    assert not errs,errs;print('Fresh Favorites, explicit Files/Recent preference, local playback, reload, no library shortcut masquerading as mix, honest unavailable Service Wave: PASS');ctx.close()
    # Full entry abort, versus static classic parse/asset absence. The recovery
    # text and safe controls appear only for the actual missing component.
    ctx=context(browser,(entry,));p,errs=boot(ctx)
    p.wait_for_selector('html[data-focus-core=missing]',state='attached',timeout=12000);p.wait_for_selector('#focus-compat-alert')
    assert p.evaluate('window.MW_LEGACY_READY && window.MW_CLASSIC_READY && !window.MWDISC')
    assert p.locator('#wv-tune').is_disabled() and p.locator('#focus-collections').is_hidden()
    p.locator('#focus-compat-alert button').last.click();p.locator('#nav-more-btn').click();p.locator('#v-more .focus-more-page button').first.click();tab(p,'fav')
    p.locator('#libtabs [data-tab=loc]').click()
    with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
    picker.value.set_files({'name':'QA - Fallback silence.wav','mimeType':'audio/wav','buffer':wav()});tab(p,'loc')
    p.locator('#libbody .row .meta b').first.click();p.wait_for_function('S.current.s==="local"&&S.playing');ctx.close()
    print('Entire module entry blocked: honest recovery banner, no fake Wave, actual local Media/import/transport still usable: PASS')
    ctx=context(browser,(entry,'app.js'));p,_=boot(ctx)
    p.wait_for_selector('html[data-focus-core=missing]',state='attached',timeout=12000);p.wait_for_selector('#focus-compat-alert');assert not p.evaluate('!!window.MW_CLASSIC_READY')
    assert p.locator('#focus-compat-alert button').count()==1;print('No classic script either: visible restart/recovery, no claim of working baseline: PASS')
    ctx.close();browser.close()
