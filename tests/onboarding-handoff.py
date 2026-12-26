"""Actual first-run setup + mobile handoff in offline, strict-CSP Chromium.
Not an Android device/graphics proof. No accounts or external media are used.
Usage: python tests/onboarding-handoff.py DIST CHROMIUM
"""
import json,mimetypes,sys,time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, Error

root=Path(sys.argv[1]).resolve();host='android-shell.test'
csp=json.loads((Path(__file__).resolve().parents[1]/'src-tauri/tauri.conf.json').read_text())['app']['security']['csp']
ua='Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A.241005.015; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36'
PULSE='#hero .mw-pulse-art'

def serve(r):
    url=urlparse(r.request.url)
    if url.hostname!=host:return r.abort()
    f=(root/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or root not in f.parents:return r.fulfill(status=404,body='')
    headers={'Content-Security-Policy':csp} if f.name=='index.html' else {}
    return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream',headers=headers)

# Poll with debugger evaluation, not Playwright's in-page wait_for_function
# helper (which uses eval and is correctly rejected by the packaged CSP).
def wait(p,expression,arg=None):
    until=time.monotonic()+14;last=None
    while time.monotonic()<until:
        try:
            last=p.evaluate(expression,arg)
            if last:return
        except Error as err:last=str(err)
        p.wait_for_timeout(80)
    raise AssertionError((expression,last))

def run(browser,w,h,mobile,lang,legacy=False,reduced=False):
    opts=dict(viewport={'width':w,'height':h},screen={'width':w,'height':h},locale=lang,service_workers='block',reduced_motion='reduce' if reduced else 'no-preference')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=ua)
    ctx=browser.new_context(**opts);ctx.route('**/*',serve)
    ctx.route_web_socket('**/*',lambda ws:ws.close())
    init="""Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>2});Object.defineProperty(navigator,'deviceMemory',{get:()=>2});"""
    if mobile:init+='window.__TAURI_INTERNALS__={};'
    if legacy:init+="if(!localStorage.getItem('mw.bg.mode'))localStorage.setItem('mw.bg.mode','wave');"
    ctx.add_init_script(init)
    p=ctx.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto('https://'+host+'/')
    wait(p,"window.MW_LEGACY_READY&&document.documentElement.dataset.focusReady==='true'&&document.querySelector('#splash').hidden")
    expected='off' if reduced else 'on'
    def pulse(value):wait(p,"([sel,want])=>document.querySelector(sel)?.dataset.motion===want",arg=[PULSE,value])
    def counters():return p.evaluate('({...window.qaField,bg:MWAura.bg})')
    if legacy:
        p.evaluate("""()=>{window.qaField={step:0,draw:0};const os=step,od=draw;step=(...a)=>{if(a[0]>0)qaField.step++;return os(...a)};draw=(...a)=>{qaField.draw++;return od(...a)}}""")
    tap=p.locator('#obnext').tap if mobile else p.locator('#obnext').click
    for step in range(5):
        wait(p,"n=>document.querySelector('#ob').dataset.step===String(n)&&document.querySelector('#obprog').getAttribute('aria-valuenow')===String(n+1)",arg=step)
        pulse('off');assert p.locator('#app').get_attribute('aria-hidden')=='true'
        animations=p.locator(PULSE).evaluate("n=>n.getAnimations({subtree:true}).map(a=>[a.playState,a.currentTime])");p.wait_for_timeout(175)
        assert animations==p.locator(PULSE).evaluate("n=>n.getAnimations({subtree:true}).map(a=>[a.playState,a.currentTime])")
        if legacy:
            a=counters();p.wait_for_timeout(350);b=counters();assert a['step']==b['step'] and a['draw']==b['draw'],(a,b)
        if step==0:
            desired='en' if lang.startswith('en') else 'ru'
            if p.evaluate('LANG')!=desired:
                choice=p.locator('#oblang [data-v='+desired+']');(choice.tap() if mobile else choice.click())
            assert p.evaluate('LANG')==desired
        if step==2:
            rows=p.locator('#obsvc .ob-svc');assert rows.count()==6
            assert p.locator('#obsvc .ob-ok').count()==0
            actual=p.locator('#obsvc [data-id=am] .ob-svc-meta small').inner_text()
            assert actual in ('Metadata search · no linked account','Поиск метаданных · без аккаунта'),actual
            # Fixture capability flags and an explicit mock OAuth profile are
            # display tests only; neither invokes a provider nor logs in.
            p.evaluate("SERVICES.forEach(s=>{s.conn=true;s.on=true});SP.me={name:'Not a verified profile'};obServices()")
            assert p.locator('#obsvc .ob-ok').count()==0
            p.evaluate("SP.me={id:'synthetic-profile',name:'QA fixture'};obServices()")
            assert p.locator('#obsvc .ob-ok').count()==1 and p.locator('#obsvc [data-id=sp] .ob-ok').count()==1
            p.evaluate('SP.me=null;obServices()');assert p.locator('#obsvc .ob-ok').count()==0
        if step==4:
            label='Search sources' if lang.startswith('en') else 'Источников поиска'
            wait(p,"label=>{const e=document.querySelector('#obsum');return e?.getClientRects().length>0&&e.innerText.includes(label)}",arg=label)
            p.evaluate("""()=>{window.qaHandoff=[];const a=document.querySelector('#app'),set=a.setAttribute.bind(a);a.setAttribute=(k,v)=>{if(k==='aria-hidden'&&v==='false')qaHandoff.push({setupHidden:document.querySelector('#ob').hidden,handoff:a.dataset.onboardingHandoff||null});return set(k,v)};}""")
        tap()
    wait(p,"document.querySelector('#ob').hidden&&document.querySelector('#app').classList.contains('ready')")
    events=p.evaluate('qaHandoff');assert len(events)==1,events
    if mobile:
        assert events==[{'setupHidden':True,'handoff':'static'}],events
        assert p.locator('#app').evaluate('n=>getComputedStyle(n).transitionDuration')=='0s'
        for sel in ('#app .main','#app .rail','#hero h1','#hero .row2'):
            assert p.locator(sel).first.evaluate('n=>getComputedStyle(n).animationName')=='none',sel
    else:assert events==[{'setupHidden':False,'handoff':None}],events
    p.evaluate('finish()');assert p.evaluate('qaHandoff')==events
    pulse(expected)
    if legacy:
        if not reduced:wait(p,'qaField.step>0&&qaField.draw>0');assert counters()['bg']=='wave'
        else:assert counters()['step']==0
    wait(p,"JSON.parse(localStorage.getItem('meowave')).ob===true")
    p.reload();wait(p,"document.querySelector('#ob').hidden&&document.querySelector('#app').classList.contains('ready')&&document.documentElement.dataset.focusReady==='true'")
    pulse(expected);assert not errors,errors
    print(f'PASS {w}x{h} {lang} mobile={mobile} legacy={legacy} reduced={reduced}: truthful sources, five real taps/clicks, hidden Wave, ordered handoff, duplicate guard, motion + persisted restart')
    ctx.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for args in [(320,640,True,'en-US'),(390,844,True,'ru-RU',True),(390,844,True,'en-US',True,True),(1366,800,False,'en-US')]:run(browser,*args)
    browser.close()
