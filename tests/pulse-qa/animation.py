"""Pulse visuals: actual DOM/SVG transforms, real navigation and simulated
visibility lifecycle. Only local resources and silent synthetic files.
Usage: python animation.py DIST CHROMIUM SCREENSHOTS
"""
from interface import *
import os
STYLE=os.environ.get('MEOWAVE_TEST_PULSE_STYLE','ribbon'); assert STYLE in ('ribbon','impulse','lines')
PULSE='#hero .mw-pulse-art'
POINTER='.mw-pulse-pointer'
CARD='#v-home'
def motion(p,enabled):
    expected='on' if enabled else 'off'
    p.wait_for_function("([sel,x])=>document.querySelector(sel)?.dataset.motion===x",arg=[PULSE,expected])
def transforms(p):
    return p.locator(POINTER).evaluate_all("""es=>es.map(e=>{
      const s=getComputedStyle(e).transform; if(s==='none')return [0,0];
      const m=new DOMMatrixReadOnly(s);return [m.m41,m.m42];
    })""")
def assert_still(p):
    # With motion off or in reduced-motion, drift animations must not progress.
    a=p.locator(PULSE).evaluate("e=>e.getAnimations({subtree:true}).map(a=>[a.playState,a.currentTime])")
    p.wait_for_timeout(240)
    b=p.locator(PULSE).evaluate("e=>e.getAnimations({subtree:true}).map(a=>[a.playState,a.currentTime])")
    assert a==b,(a,b)
def on_init(ctx,memory=8,cores=8):
    ctx.add_init_script(f"""Object.defineProperty(navigator,'hardwareConcurrency',{{get:()=>{cores}}});
      Object.defineProperty(navigator,'deviceMemory',{{get:()=>{memory}}});""")
def animation_boot(browser,mobile,reduced,memory=8,cores=8):
    w,h=(390,844) if mobile else (1366,800)
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=1,reduced_motion=reduced,service_workers='block',locale='ru-RU')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts);on_init(ctx,memory,cores);ctx.route('**/*',route)
    if STYLE!='ribbon':ctx.add_init_script("try{localStorage.setItem('mw.pulse.style',"+repr(STYLE)+")}catch{}")
    p=ctx.new_page();p.set_default_timeout(6500)
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'))
    p.wait_for_function('window.MW_LEGACY_READY')
    for s in range(5):p.locator('#obnext').click()
    p.wait_for_function("document.querySelector('#ob').hidden")
    assert p.locator(PULSE).get_attribute('data-variant')==STYLE
    return ctx,p,errs
def desktop(browser):
    ctx,p,errs=animation_boot(browser,False,'no-preference')
    try:
        p.locator(PULSE).wait_for(state='visible')
        motion(p,True)
        p.wait_for_function("(sel)=>document.querySelector(sel).getAnimations({subtree:true}).some(a=>a.playState==='running')",arg=PULSE)
        assert p.locator(PULSE+' .mw-pulse-beat').count()>0 and p.locator(PULSE+' .mw-pulse-breathe').count()>0
        assert p.locator(PULSE).get_attribute('aria-hidden')=='true'
        # Art is bounded to card and doesn't receive clicks.
        assert p.locator(PULSE).evaluate("e=>getComputedStyle(e).pointerEvents")=='none'
        b=p.locator(CARD).bounding_box()
        first=transforms(p);assert first
        orig=p.locator('#start').bounding_box()
        p.mouse.move(b['x']+b['width']*.85,b['y']+b['height']*.20,steps=6)
        p.wait_for_timeout(260);second=transforms(p)
        assert any(abs(v[0])+abs(v[1])>0.15 for v in second),(first,second)
        assert all(abs(v[0])<=12.5 and abs(v[1])<=12.5 for v in second),second
        after=p.locator('#start').bounding_box()
        assert abs(after['x']-orig['x'])<1 and abs(after['y']-orig['y'])<1,(orig,after)
        p.mouse.move(4,4);p.wait_for_timeout(750)
        assert all(abs(v[0])+abs(v[1])<.25 for v in transforms(p)),transforms(p)
        # Collections are in-flow now; opening the disclosure must not stop a
        # visibly onscreen Pulse simply because a provider section is expanded.
        # Scrolling the actual card fully out of the viewport, however, must
        # stop it; then scrolling home restores motion.
        if visible(p,'#hs-toggle'):
            p.locator('#hs-toggle').click()
            assert p.evaluate("document.documentElement.dataset.hs!=='open'")
            home_top(p);motion(p,True)
            flow=p.locator('.pulse-home-scroll')
            flow.evaluate('e=>e.scrollTop=e.scrollHeight')
            p.wait_for_timeout(200)
            card=p.locator('#hero .mw-pulse-card').bounding_box();bounds=flow.bounding_box()
            if card and bounds and card['y']+card['height']<=bounds['y']+1:
                motion(p,False);assert_still(p)
            p.locator('#hs-toggle').click();home_top(p);motion(p,True)
        more(p,'settings');motion(p,False);assert_still(p)
        p.locator('#settabs [data-stab=look]').click()
        p.locator('#bgfps [data-v="30"]').click()
        p.locator('#setov-close').click()
        p.wait_for_function("document.querySelector('#setov').dataset.open!=='true'")
        p.locator('[data-nav=home]').click();home_top(p);motion(p,True)
        p.wait_for_function("(sel)=>document.querySelector(sel)?.dataset.budget==='low'",arg=PULSE)
        timing=p.locator(PULSE).evaluate("e=>[...e.querySelectorAll('.mw-pulse-breathe,.mw-pulse-drift')].map(x=>{let s=getComputedStyle(x);return [s.animationTimingFunction,s.animationDuration]})")
        for method,duration in timing:
            assert method.startswith('steps(') and 360/float(duration.rstrip('s'))<=30.1,(method,duration)
        # Borrow no native media or account: actual user import and play.
        import_files(p,False)
        motion(p,False);assert_still(p)
        p.locator('#libbody .row').first.locator('.meta b').click()
        p.wait_for_function("!A.audio.paused && S.playing")
        p.locator('[data-nav=home]').click();home_top(p);motion(p,True)
        p.wait_for_function("(sel)=>document.querySelector(sel).dataset.playing==='true'",arg=PULSE)
        p.locator('#play').click();p.wait_for_function("(sel)=>document.querySelector(sel).dataset.playing==='false'",arg=PULSE)
        # Full player overlay must stop hidden Wave rendering.
        open_player(p,False);motion(p,False);assert_still(p)
        p.evaluate("closeFP()");motion(p,True)
        # Simulated browser visibility transition (explicitly not OS screen-off).
        p.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
            Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});
            document.dispatchEvent(new Event('visibilitychange'));}""")
        motion(p,False);assert_still(p)
        p.evaluate("""()=>{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));}""")
        motion(p,True)
        more(p,'settings');p.locator('#settabs [data-stab=look]').click()
        p.locator('#bgmode [data-v="off"]').click();p.locator('#setov-close').click()
        p.wait_for_function("document.querySelector('#setov').dataset.open!=='true'")
        p.locator('[data-nav=home]').click()
        p.wait_for_function("(sel)=>document.querySelector(sel)?.dataset.bgOff==='true'",arg=PULSE)
        motion(p,False);assert_still(p)
        assert not errs,errs
        print('PASS desktop Pulse events, pointer <=12px, rest, playing/paused, away-view, full player overlay, simulated hidden, bg=off',flush=True)
    finally:ctx.close()
def mobile(browser):
    ctx,p,errs=animation_boot(browser,True,'no-preference')
    try:
        motion(p,True)
        assert p.evaluate("matchMedia('(pointer:coarse)').matches")
        b=p.locator(CARD).bounding_box()
        swipe(p,b['x']+b['width']*.7,b['y']+b['height']*.45,b['x']+b['width']*.7,b['y']+b['height']*.65)
        assert all(abs(v[0])+abs(v[1])<.15 for v in transforms(p)),transforms(p)
        # Motion should not steal touch and scrolling controls remain reachable.
        p.locator('#hs-toggle').click();assert p.locator('#hs-toggle').get_attribute('aria-expanded')=='true'
        p.locator('#hs-toggle').click();home_top(p);motion(p,True)
        assert not errs,errs
        print('PASS mobile Pulse never follows touch; collections remain reachable',flush=True)
    finally:ctx.close()
def static(browser,mobile,reduced,memory,cores):
    ctx,p,errs=animation_boot(browser,mobile,reduced,memory,cores)
    try:
        motion(p,False);assert p.locator(PULSE).get_attribute('data-static')=='true'
        assert_still(p)
        assert not errs,errs
        print('PASS static mode',mobile,reduced,memory,cores,flush=True)
    finally:ctx.close()
def weak_motion(browser):
    # The WebView reports coarse RAM/CPU values. Weak hardware now uses the
    # low-work decorative motion profile instead of a static appearance. An
    # explicit reduce/lite/off remains a user choice and is tested separately.
    ctx,p,errs=animation_boot(browser,True,'no-preference',2,2)
    try:
        motion(p,True);art=p.locator(PULSE)
        assert art.get_attribute('data-static')=='false'
        assert art.get_attribute('data-budget')=='low'
        p.wait_for_function("(sel)=>document.querySelector(sel)?.getAnimations({subtree:true}).some(a=>a.playState==='running')",arg=PULSE)
        timings=art.evaluate("e=>[...e.querySelectorAll('.mw-pulse-drift,.mw-pulse-breathe')].map(e=>{let s=getComputedStyle(e);return [s.animationTimingFunction,s.animationDuration]})")
        for method,duration in timings:
            if duration=='0s':continue
            m=re.match(r'steps\((\d+)',method)
            assert m and int(m.group(1))/float(duration.rstrip('s'))<=30.1,(method,duration)
        def shimmer():return art.locator('.mw-pulse-drift-1,.mw-pulse-drift-2').evaluate_all("es=>es.map(e=>Number(getComputedStyle(e).opacity))")
        samples=[shimmer()]
        for _ in range(3):
            p.wait_for_timeout(750);samples.append(shimmer())
            assert float(art.get_attribute('data-energy'))==0 and float(art.get_attribute('data-beat'))==0,'idle shimmer must not fabricate audio'
        assert any(max(z)-min(z)>.035 for z in zip(*samples)),('weak decorative shimmer too subtle or stalled',samples)
        print('PASS weak Android still visibly shimmers, low budget, idle energy and beat remain zero',samples,flush=True)
        assert not errs,errs
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    tests=[('desktop',lambda:desktop(browser)),('mobile',lambda:mobile(browser)),
           ('reduced-motion',lambda:static(browser,False,'reduce',8,8)),
           ('low-power',lambda:weak_motion(browser))]
    for n,f in tests:
        try:f()
        except Exception as e:failures.append((n,str(e)));print('FAIL',n,e,flush=True);traceback.print_exc()
    browser.close();assert not failures,failures
