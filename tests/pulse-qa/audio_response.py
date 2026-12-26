"""Audio-reactive Wave acceptance, no music recordings: generated diagnostic
PCM has alternating silence and short nonmusical sine-frequency bursts.
Playwright blocks every network request except the locally built UI.
"""
import array, math, statistics, time, os
from interface import *
PULSE='#hero .mw-pulse-art'
STYLE=os.environ.get('MEOWAVE_TEST_PULSE_STYLE','ribbon'); assert STYLE in ('ribbon','impulse','lines')
def burst():
    rate=16000; duration=16
    wave_data=io.BytesIO()
    data=array.array('h')
    for i in range(rate*duration):
        t=i/rate;phase=t%2.8
        gate=min(1.,max(0.,(phase-1.4)*20),max(0.,(2.65-phase)*20))
        # Diagnostic multi-frequency stimulus, no composition/melody/rhythm bed.
        signal=sum(math.sin(2*math.pi*f*t) for f in (102.,189.,283.,374.))/4
        data.append(int(16000*gate*signal))
    if sys.byteorder!='little':data.byteswap()
    with wave.open(wave_data,'wb') as w:
        w.setparams((1,2,rate,0,'NONE','not compressed'));w.writeframes(data.tobytes())
    return wave_data.getvalue()
TESTFILES=[{'name':'QA - Diagnostic signal.wav','mimeType':'audio/wav','buffer':burst()},
           {'name':'QA - Diagnostic silence.wav','mimeType':'audio/wav','buffer':silence(25)}]
def state(p):
    return p.locator(PULSE).evaluate("""e=>({mode:e.dataset.analysis,motion:e.dataset.motion,
        playing:e.dataset.playing,energy:Number(e.dataset.energy),beat:Number(e.dataset.beat),
        cssEnergy:parseFloat(e.style.getPropertyValue('--pulse-energy')||getComputedStyle(e).getPropertyValue('--pulse-energy')),
        cssBeat:parseFloat(e.style.getPropertyValue('--pulse-beat')||getComputedStyle(e).getPropertyValue('--pulse-beat')),
        t:A.audio?.currentTime||0,an:!!A.an,appBeat:typeof AB==='object'?AB.beat:null,
        appBass:typeof AB==='object'?AB.bass:null})""")
def wait_state(p,mode):
    p.wait_for_function("([sel,x])=>document.querySelector(sel)?.dataset.analysis===x",arg=[PULSE,mode])
def run(browser,mobile):
    w,h=(390,844) if mobile else (1366,800)
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=1,reduced_motion='no-preference',service_workers='block',locale='ru-RU')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts)
    if STYLE!='ribbon':ctx.add_init_script("try{localStorage.setItem('mw.pulse.style',"+repr(STYLE)+")}catch{}")
    ctx.add_init_script("""Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>8});""")
    ctx.route('**/*',route)
    p=ctx.new_page();p.set_default_timeout(6500)
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    label='mobile' if mobile else 'desktop'
    try:
        p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'))
        p.wait_for_function('window.MW_LEGACY_READY')
        for s in range(5):p.locator('#obnext').click()
        p.wait_for_function("document.querySelector('#ob').hidden")
        wait_state(p,'idle')
        assert p.locator(PULSE).get_attribute('data-variant')==STYLE
        p.locator('[data-nav=library]').click()
        p.locator('#libtabs [data-tab=loc]').click()
        import_btn=p.locator('#pulse-add-files')
        assert import_btn.is_visible()
        with p.expect_file_chooser() as picker:import_btn.click()
        picker.value.set_files(TESTFILES)
        if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected')!='true':
            p.locator('#libtabs [data-tab=loc]').click()
        p.locator('#libbody .row').filter(has_text='Diagnostic signal').locator('.meta b').click()
        p.wait_for_function("S.playing && !A.audio.paused && A.audio.duration>15")
        p.locator('[data-nav=home]').click()
        wait_state(p,'local')
        assert state(p)['an'],'web audio analyser unavailable during controlled local playback'
        samples=[]; deadline=time.monotonic()+10
        while time.monotonic()<deadline:
            s=state(p)
            if s['t']>=7.7:break
            samples.append(s);p.wait_for_timeout(85)
        assert len(samples)>35,len(samples)
        assert all(0<=s['energy']<=1 and 0<=s['beat']<=1 for s in samples),samples
        high=[s['energy'] for s in samples if 1.95<s['t']%2.8<2.5]
        low=[s['energy'] for s in samples if .8<s['t']%2.8<1.3]
        assert high and low,(samples[0],samples[-1])
        hm,lm=statistics.median(high),statistics.median(low)
        peak=max(s['beat'] for s in samples);amp=max(s['energy'] for s in samples)
        print(label,'actual signal',len(samples),'quiet=',round(lm,3),'loud=',round(hm,3),'energy max=',round(amp,3),'beat max=',round(peak,3),'analyzer bass max=',round(max(s['appBass'] or 0 for s in samples),3),flush=True)
        assert hm>lm+.05,(hm,lm)
        assert peak>.05,'no measured beat response to actual test bursts'
        css=[s for s in samples if math.isfinite(s['cssEnergy']) and math.isfinite(s['cssBeat'])]
        assert css and all(abs(s['cssEnergy']-s['energy'])<.035 and abs(s['cssBeat']-s['beat'])<.035 for s in css),'CSS does not consume measured diagnostics'
        # Hiding Wave while the file is still playing must stop diagnostics
        # and energy/beat updates without stopping independent audio.
        p.locator('[data-nav=library]').click();wait_state(p,'disabled')
        before=state(p)
        p.wait_for_timeout(450)
        after=state(p)
        assert before['energy']==after['energy']==0 and before['beat']==after['beat']==0,(before,after)
        assert after['t']>before['t']+.15 and p.evaluate('S.playing'),(before,after)
        p.locator('[data-nav=home]').click();wait_state(p,'local')
        print('PASS',label,'off-view energy updates stop while playback continues',flush=True)
        p.locator('#play').click()
        p.wait_for_function("!S.playing && A.audio.paused");wait_state(p,'idle')
        assert state(p)['energy']<.02 and state(p)['beat']<.02, state(p)
        print('PASS',label,'pause clears reactive state',flush=True)
        p.locator('[data-nav=library]').click()
        p.locator('#libbody .row').filter(has_text='Diagnostic silence').locator('.meta b').click()
        p.wait_for_function("S.playing && !A.audio.paused && A.audio.duration>24")
        p.locator('[data-nav=home]').click();wait_state(p,'local')
        p.wait_for_timeout(2200)
        clean=[]
        for _ in range(10):clean.append(state(p));p.wait_for_timeout(80)
        assert max(s['energy'] for s in clean)<.08 and max(s['beat'] for s in clean)<.08,clean
        print('PASS',label,'actual silent audio has no synthetic beat',flush=True)
        # Controlled unavailable-input simulation, not a real audio-device failure.
        p.evaluate("window.qaAnalyser=A.an;A.an=null")
        try:
            wait_state(p,'unavailable')
            s=state(p);assert s['energy']<.02 and s['beat']<.02,s
            assert p.evaluate("S.playing"),'decorative analyser failure altered playback'
        finally:p.evaluate("A.an=window.qaAnalyser;delete window.qaAnalyser")
        wait_state(p,'local')
        assert not errs,errs
        print('PASS',label,'unavailable analyser idles without affecting playback',flush=True)
        if p.locator('#focus-root').count():
            assert p.locator(PULSE).get_attribute('data-meter-source')=='local'
            # The explicitly enabled old Wave renderer shares its actual
            # analyser in the new Impulse artwork (not a second meter loop).
            more(p,'settings');p.locator('#settabs [data-stab=look]').click()
            p.locator('#bgmode [data-v="wave"]').click();p.locator('#setov-close').click()
            p.locator('[data-nav=home]').click()
            p.wait_for_function("(sel)=>document.querySelector(sel)?.dataset.meterSource==='shared'",arg=PULSE)
            start=p.evaluate("F.t");p.wait_for_timeout(350)
            assert p.evaluate("S.playing && F.t>arguments[0]".replace('arguments[0]',str(start)))
            assert state(p)['energy']<.08 and state(p)['beat']<.08
            print('PASS',label,'explicit legacy physics moves and shares actual silence meter',flush=True)
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    for mobile in [False,True]:
        try:run(browser,mobile)
        except Exception as e:failures.append((mobile,str(e)));print('FAIL',mobile,e,flush=True);traceback.print_exc()
    browser.close();assert not failures,failures
