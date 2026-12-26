"""Focus's default background and preserved explicit classic/Aura physics.
Usage: python background-legacy.py DIST CHROMIUM SCREENSHOTS
Only locally built UI; no account or external request is allowed.
Tests actual renderer invocation and particle position evolution, not a
claim that an Android device can sustain a precise FPS.
"""
from interface import *
import os
def counters(p):
    return p.evaluate("()=>({...window.qaBg,n:F?.n||0,bg:window.MWAura?.bg,tw:window.MWAura?.tabs,fps:window.MWAura?.fps})")
def hook(p):
    p.evaluate("""()=>{
      window.qaBg={step:0,draw:0,aura:0};
      const os=step,od=draw,oa=window.MWAura.frame;
      step=(dt,lvl)=>{if(dt>0)qaBg.step++;return os(dt,lvl)};
      draw=(lvl)=>{qaBg.draw++;return od(lvl)};
      window.MWAura.frame=(dt,lvl)=>{if(dt>0)qaBg.aura++;return oa(dt,lvl)};
    }""")
def open_appearance(p):
    more(p,'settings');p.locator('#settabs [data-stab=look]').click()
    p.locator('#bgmode').wait_for(state='visible')
def close_appearance(p):
    p.locator('#setov-close').click()
    p.wait_for_function("document.querySelector('#setov')?.dataset.open!=='true'")
    if p.locator('#v-more').count() and p.locator('#v-more').get_attribute('data-active')=='true':
        p.locator('[data-nav=home]').click()
def bgmode(p,mode):
    open_appearance(p)
    p.locator('#bgmode [data-v="'+mode+'"]').click()
    close_appearance(p)
    p.wait_for_function("mode=>window.MWAura?.bg===mode",arg=mode)
def available_legacy(p):
    open_appearance(p)
    options=p.locator('#bgmode [data-v]').evaluate_all("es=>es.map(e=>e.dataset.v)")
    initial=p.evaluate("MWAura.bg")
    close_appearance(p)
    for k in ['legacy','classic','particles','old']:
        if k in options:return k
    if 'wave' in options and ('pulse' in options or initial!='wave'):return 'wave'
    raise AssertionError(('explicit old physics is not selectable',options,initial))
def assert_idle(p,key,delay=600):
    a=counters(p)[key];p.wait_for_timeout(delay);b=counters(p)[key]
    assert b<=a+1,(key,a,b,counters(p))
def boot_bg(browser,mobile,reduced):
    w,h=(390,844) if mobile else (1366,800)
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=1,reduced_motion=reduced,service_workers='block',locale='ru-RU')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts)
    ctx.add_init_script("""Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});Object.defineProperty(navigator,'deviceMemory',{get:()=>8});""")
    ctx.route('**/*',route);p=ctx.new_page();p.set_default_timeout(7000)
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'));p.wait_for_function("window.MW_LEGACY_READY&&window.MWAura")
    for s in range(5):p.locator('#obnext').click()
    p.wait_for_function("document.querySelector('#ob').hidden")
    return ctx,p,errs
def run(browser,mobile,reduced):
    label=('mobile' if mobile else 'desktop')+'-'+reduced
    ctx,p,errs=boot_bg(browser,mobile,reduced)
    try:
        hook(p)
        # Fresh Focus defaults should not run the old physics behind the UI.
        initial=counters(p);assert initial['bg'] not in ('legacy','classic','particles','old','aura'),initial
        assert_idle(p,'step');assert_idle(p,'aura')
        snap(p,label+'-focus-default')
        legacy=available_legacy(p)
        bgmode(p,legacy)
        open_appearance(p)
        p.locator('#dens [data-v="1400"]').click()
        p.locator('#pspeed [data-v="1.2"]').click()
        p.locator('#glow [data-v="0"]').click()
        p.locator('#bgfps [data-v="30"]').click()
        p.locator('#bgtabs [data-v="off"]').click()
        close_appearance(p)
        assert p.evaluate("S.dens===1400&&S.pspeed===1.2&&S.glow===0")
        assert p.evaluate("MWAura.fps===30&&MWAura.tabs==='off'")
        if reduced=='reduce':
            assert_idle(p,'step')
        else:
            p.wait_for_function("F.n>0&&F.p.length>0&&qaBg.step>1")
            old=counters(p)
            pos=p.evaluate("F.p.slice(0,20).map(x=>[x.x,x.y])")
            p.wait_for_timeout(800)
            end=counters(p)
            newpos=p.evaluate("F.p.slice(0,20).map(x=>[x.x,x.y])")
            assert old['n']>0 and end['n']>0,(old,end)
            assert end['step']-old['step']>=3 and end['step']-old['step']<50,(old,end)
            assert pos!=newpos,'legacy particle coordinates are static'
            if not mobile:
                before=p.evaluate("[F.mx,F.my]")
                p.mouse.move(700,300);p.wait_for_timeout(80)
                assert p.evaluate("[F.mx,F.my]")!=before,'legacy pointer physics lost'
            # Density changes actual simulation population, not just label.
            n=end['n'];open_appearance(p);p.locator('#dens [data-v="3200"]').click();close_appearance(p)
            # Mobile/low-end deliberately caps the physical particle count.
            # The preference must be respected up to this preexisting cap,
            # not force excess particles merely to make a label change.
            p.wait_for_function("S.dens===3200&&F.n>0")
            if mobile:
                expected=p.evaluate("Math.round(safeParticleDensity(3200)*.45)")
                assert p.evaluate("F.n")==expected,(expected,p.evaluate("F.n"))
                print('density cap honored',label,'requested 3200, effective',expected,flush=True)
            else:
                p.wait_for_function("n=>F.n>n",arg=n)
            snap(p,label+'-legacy')
            p.locator('[data-nav=library]').click()
            assert_idle(p,'step')
            p.locator('[data-nav=home]').click()
            a=counters(p)['step'];p.wait_for_function("n=>qaBg.step>n+2",arg=a)
        bgmode(p,'aura')
        if reduced=='reduce':
            assert_idle(p,'aura')
        else:
            p.wait_for_function("window.MWAura.on===true&&document.querySelector('#aura').width>1")
            a=counters(p)['aura'];p.wait_for_function("n=>qaBg.aura>n+2",arg=a)
            assert_idle(p,'step')
            snap(p,label+'-aura')
        bgmode(p,'off')
        assert_idle(p,'step');assert_idle(p,'aura')
        assert p.evaluate("document.documentElement.dataset.bg==='off'")
        snap(p,label+'-off')
        # Explicit customization must survive, even when Focus new default
        # would otherwise use a black/own-Pulse background.
        bgmode(p,legacy)
        p.reload();p.wait_for_function("window.MW_LEGACY_READY&&window.MWAura")
        p.wait_for_function("document.querySelector('#ob').hidden")
        assert p.evaluate("mode=>MWAura.bg===mode&&MWAura.fps===30&&MWAura.tabs==='off'&&S.pspeed===1.2&&S.glow===0",legacy)
        hook(p)
        if reduced=='reduce':assert_idle(p,'step')
        else:p.wait_for_function("qaBg.step>2&&F.n>0")
        assert not errs,errs
        print('PASS',label,'Focus default; explicit legacy/custom physics and Aura; off/reduced; settings persistence; tabs behavior',flush=True)
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    cases=[(True,'no-preference')] if os.getenv('MEOWAVE_BG_ONLY')=='mobile' else [(False,'no-preference'),(True,'no-preference'),(False,'reduce'),(True,'reduce')]
    for args in cases:
        try:run(browser,*args)
        except Exception as e:failures.append((args,str(e)));print('FAIL',args,e,flush=True);traceback.print_exc()
    browser.close();assert not failures,failures
