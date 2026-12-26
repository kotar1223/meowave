"""Wave color/settings acceptance, no network services or protected media.
Usage: python palette.py DIST CHROMIUM SCREENSHOTS
Images are original synthetic test swatches; WAVs contain digital silence.
Even the tainted-origin fixture is served from local Python bytes.
"""
import base64,colorsys,json,re,statistics,os
from collections import Counter
from PIL import Image,ImageDraw
from interface import *
STYLE=os.environ.get('MEOWAVE_TEST_PULSE_STYLE','ribbon'); assert STYLE in ('ribbon','impulse','lines')
PULSE='#hero .mw-pulse-art'; TRIGGER='#wave-look-open'; DIALOG='#pulse-wave-settings'; RANGE='#pulse-glow'
COVER_A=[(230,40,50),(35,205,80),(35,90,235),(235,165,25)]
COVER_B=[(170,30,225),(18,190,195),(235,85,22),(150,210,35)]
GRAY=[(50,50,50),(95,95,95),(145,145,145),(210,210,210)]
ONE_HUE=[(20,62,185),(37,80,209),(50,100,235),(70,117,242)]
TAINT_URL='https://qa-cover.test/tainted.png'
NAMES=['Multicolor A','Multicolor B','Gray cover','One hue cover','Missing cover','Tainted cover']
def png(colors):
    im=Image.new('RGB',(64,64))
    d=ImageDraw.Draw(im)
    for i,c in enumerate(colors):
        x=(i%2)*32;y=(i//2)*32;d.rectangle((x,y,x+31,y+31),fill=c)
    s=io.BytesIO();im.save(s,format='PNG');return s.getvalue()
def uri(colors):return 'data:image/png;base64,'+base64.b64encode(png(colors)).decode()
FILES=[{'name':'QA - '+n+'.wav','mimeType':'audio/wav','buffer':silence(180)} for n in NAMES]
ART=[uri(COVER_A),uri(COVER_B),uri(GRAY),uri(ONE_HUE),'',TAINT_URL]
def color_selector(mode):return DIALOG+' [data-pulse-color="'+mode+'"]'
def mode_wait(p,mode,status=None):
    try:
        p.wait_for_function("([sel,mode,status])=>{let e=document.querySelector(sel);return e?.dataset.colorMode===mode&&(!status||status.includes(e.dataset.paletteStatus))}",arg=[PULSE,mode,list(status) if status else None])
    except Exception as e:
        raise AssertionError(('palette mode/state mismatch',mode,status,diag(p))) from e
def mode_attr(p):return p.locator(PULSE).get_attribute('data-color-mode')
def diag(p):
    return p.locator(PULSE).evaluate("""e=>({status:e.dataset.paletteStatus,count:Number(e.dataset.paletteCount),mode:e.dataset.colorMode,
      glow:e.dataset.glow,raw:e.dataset.palette||'',cssGlow:getComputedStyle(e).getPropertyValue('--pulse-glow').trim()})""")
def open_dialog(p,mobile,keyboard=False):
    wave_appearance_open(p,mobile,keyboard)
    assert p.locator(DIALOG).get_attribute('role')=='dialog'
    assert p.locator(DIALOG).get_attribute('aria-label') or p.locator(DIALOG).get_attribute('aria-labelledby')
def close_dialog(p,keyboard=True):
    wave_appearance_close(p,keyboard)
def choose(p,mode,mobile,keyboard=False,leave_open=False):
    if not visible(p,DIALOG):open_dialog(p,mobile,keyboard)
    b=p.locator(color_selector(mode));b.wait_for(state='visible')
    if keyboard:b.focus();p.keyboard.press('Enter')
    elif mobile:b.tap()
    else:b.click()
    # User controls, not injected application state.
    assert b.get_attribute('aria-pressed')=='true'
    assert p.locator(DIALOG+' [data-pulse-color][aria-pressed="true"]').count()==1
    mode_wait(p,mode)
    if not leave_open:close_dialog(p,keyboard=True)
def rgb_css(p,values):
    return p.evaluate("""xs=>{let c=document.createElement('canvas');c.width=c.height=1;
      let x=c.getContext('2d',{willReadFrequently:true});return xs.map(s=>{x.clearRect(0,0,1,1);x.fillStyle='rgba(0,0,0,0)';x.fillStyle=s;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data].slice(0,3)})}""",values)
def gradient(p):
    # The *actual rendered* SVG gradient colors, not just a declared mode.
    s=p.locator(PULSE).evaluate("""e=>[...e.querySelectorAll('linearGradient stop,radialGradient stop')].map(n=>getComputedStyle(n).stopColor)""")
    assert s,'no real gradient stops in artwork'
    return rgb_css(p,s)
def chromatic(rgb):return max(rgb)-min(rgb)>25 and colorsys.rgb_to_hsv(*(v/255 for v in rgb))[1]>.19
def hue(rgb):return colorsys.rgb_to_hsv(*(v/255 for v in rgb))[0]*360
def hd(a,b):return abs((a-b+180)%360-180)
def families(colors,source):
    out=set()
    for c in colors:
        if not chromatic(c):continue
        d=[hd(hue(c),hue(s)) for s in source]
        if min(d)<=29:out.add(d.index(min(d)))
    return out
def chrome_neutral(p,label):
    # Measure screenshots of actual surrounding controls, with only the
    # user's original album picture excluded. Artwork Wave itself remains
    # intentionally colored and outside this chrome test.
    im=Image.open(io.BytesIO(p.screenshot(animations='disabled'))).convert('RGB')
    draw=ImageDraw.Draw(im);w,h=im.size
    for rect in p.locator('.art,.mw-current-cover,.focus-side-cover,.focus-side-art').evaluate_all("es=>es.filter(e=>e.getClientRects().length).map(e=>{let b=e.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom]})"):
        draw.rectangle(tuple(round(q) for q in rect),fill=(0,0,0))
    for selector in ['#rail','.bar','#start','#focus-top-search','#focus-top-settings','#v-library']:
        n=p.locator(selector).first
        if not n.count() or not n.is_visible():continue
        b=n.bounding_box()
        l=max(0,int(b['x']));t=max(0,int(b['y']));r=min(w,int(b['x']+b['width']));z=min(h,int(b['y']+b['height']))
        if r<=l or z<=t:continue
        vals=list(im.crop((l,t,r,z)).getdata())
        frac=sum(max(c)-min(c)>15 for c in vals)/max(1,len(vals))
        assert frac<.025,(label,selector,'colored chrome outside cover',frac)
def assert_neutral(p,what):
    g=gradient(p);assert not any(chromatic(c) for c in g),(what,g,diag(p))
def check_palette(p,source,what):
    mode_wait(p,'artwork',{'ready'})
    d=diag(p);g=gradient(p)
    # A saturated 4-quadrant input has multiple distinguishable sampled hues.
    # Require at least 3 sampled colors, and >=2 independently observable
    # hues in the final gradient (which may also include intentional white).
    assert d['count']>=3,(what,d,g)
    matches=families(g,source)
    assert len(matches)>=2,(what,'gradient lacks distinct real input hues',g,source,d)
    if d['raw']:
        try:raw=json.loads(d['raw'])
        except Exception:raw=re.findall(r'#[0-9a-f]{6}',d['raw'],re.I)
        if isinstance(raw,list) and raw and all(isinstance(x,str) for x in raw):
            rawrgb=rgb_css(p,raw)
            assert len(families(rawrgb,source))>=3,(what,'raw sampled palette',rawrgb,source)
    print('PALETTE',what,'status',d['status'],'count',d['count'],'gradient',g,'source hue families',sorted(matches),flush=True)
    return g
def select_track(p,mobile,name):
    p.locator('[data-nav=library]').click()
    if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected')!='true':
        p.locator('#libtabs [data-tab=loc]').click()
    p.locator('#libbody .row').filter(has_text=name).locator('.meta b').click()
    p.wait_for_function("x=>S.current.t===x && S.playing && !A.audio.paused",arg=name)
    p.locator('[data-nav=home]').click()
    p.wait_for_function("document.querySelector('#v-home').dataset.active==='true'")
def current_accent(p):
    return p.evaluate("()=>[document.documentElement.dataset.accent,getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),document.documentElement.dataset.theme]")
def import_original(p):
    p.locator('[data-nav=library]').click()
    p.locator('#libtabs [data-tab=loc]').click()
    with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
    picker.value.set_files(FILES)
    if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected')!='true':
        p.locator('#libtabs [data-tab=loc]').click()
    p.wait_for_function("document.querySelectorAll('#libbody .row').length===6")
    p.evaluate("""([names,arts])=>{names.forEach((name,i)=>{const tr=TRACKS.find(t=>t.s==='local'&&t.t===name);tr.art=arts[i]||null});renderLib()}""",[NAMES,ART])
def set_appearance(p,theme=None,accent=None):
    more(p,'settings')
    p.locator('#settabs [data-stab=look]').click()
    if theme:p.locator('#theme [data-v="'+theme+'"]').click()
    if accent:p.locator('#accent [data-sw="'+accent+'"]').click()
    p.locator('#setov-close').click()
    p.wait_for_function("document.querySelector('#setov').dataset.open!=='true'")
    p.locator('[data-nav=home]').click()
def run(browser,mobile):
    w,h=(390,844) if mobile else (1366,800)
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=1,reduced_motion='reduce',service_workers='block',locale='ru-RU')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts)
    if STYLE!='ribbon':ctx.add_init_script("try{localStorage.setItem('mw.pulse.style',"+repr(STYLE)+")}catch{}")
    attempted=Counter()
    def offline(r):
        if r.request.url==TAINT_URL:
            attempted[TAINT_URL]+=1
            # Deliberately fail the CORS-mode decode. Some Playwright route
            # implementations normalize response CORS headers; enforce
            # the fixture's policy explicitly. The non-CORS image below
            # remains displayable but canvas-tainted.
            headers={k.lower():v for k,v in r.request.headers.items()}
            if headers.get('sec-fetch-mode')=='cors' or headers.get('origin'):
                return r.fulfill(status=403,body='',headers={'Cache-Control':'no-store'})
            # The image bytes are synthesized locally.
            return r.fulfill(status=200,body=png(COVER_A),content_type='image/png',headers={'Cache-Control':'no-store'})
        u=urlparse(r.request.url)
        if u.hostname!='meowave.test':
            attempted[r.request.url]+=1
        return route(r)
    ctx.route('**/*',offline)
    ctx.add_init_script("""Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});Object.defineProperty(navigator,'deviceMemory',{get:()=>8})""")
    p=ctx.new_page();p.set_default_timeout(7000)
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    label='mobile' if mobile else 'desktop'
    try:
        p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'))
        p.wait_for_function('window.MW_LEGACY_READY')
        for s in range(5):p.locator('#obnext').click()
        p.wait_for_function("document.querySelector('#ob').hidden")
        mode_wait(p,'white',{'white'})
        assert p.locator(PULSE).get_attribute('data-variant')==STYLE
        assert_neutral(p,'default white')
        # The approved Focus design puts customization in Settings too.
        # If the integration exposes this route, it must open the real
        # shared appearance dialog, not a second fake preferences store.
        more(p,'settings');p.locator('#settabs [data-stab=look]').click()
        shortcut=p.locator('#settings-wave-look')
        if p.locator('#focus-root').count():assert shortcut.count(),'Focus Settings is missing Wave appearance entry'
        if shortcut.count():
            shortcut.focus();p.keyboard.press('Enter')
            p.locator(DIALOG).wait_for(state='visible')
            assert p.locator(color_selector('white')).get_attribute('aria-pressed')=='true'
            p.keyboard.press('Escape');p.locator(DIALOG).wait_for(state='hidden')
            if visible(p,'#setov-close'):
                assert shortcut.evaluate("e=>document.activeElement===e"),'closing Wave appearance from Settings lost caller focus'
        if visible(p,'#setov-close'):p.locator('#setov-close').click()
        p.locator('[data-nav=home]').click()
        baseaccent=current_accent(p);assert baseaccent[0]=='none' and baseaccent[2]=='dark',baseaccent
        open_dialog(p,mobile,keyboard=True)
        slider=p.locator(RANGE);assert slider.get_attribute('type')=='range'
        assert slider.get_attribute('aria-label') or slider.get_attribute('aria-labelledby') or p.locator('label[for="pulse-glow"]').count()
        assert int(slider.input_value())==40
        slider.focus();p.keyboard.press('Home');assert int(slider.input_value())==0
        low=float(diag(p)['cssGlow'])
        p.wait_for_timeout(180)
        lowOpacity=p.locator('.mw-pulse-glow').first.evaluate("e=>Number(getComputedStyle(e).opacity)")
        p.keyboard.press('End');assert int(slider.input_value())==100
        high=float(diag(p)['cssGlow']);assert high>low+.5,(low,high)
        p.wait_for_timeout(180)
        highOpacity=p.locator('.mw-pulse-glow').first.evaluate("e=>Number(getComputedStyle(e).opacity)")
        assert highOpacity>lowOpacity+.3,(lowOpacity,highOpacity)
        if mobile:
            b=slider.bounding_box();slider.tap(position={'x':b['width']*.60,'y':b['height']/2})
            assert 25<int(slider.input_value())<90,slider.input_value()
        slider.focus();p.keyboard.press('Home')
        for _ in range(13):p.keyboard.press('ArrowRight')
        assert int(slider.input_value())==65
        close_dialog(p,keyboard=True)
        import_original(p)
        select_track(p,mobile,'Multicolor A')
        choose(p,'artwork',mobile,keyboard=True)
        a=check_palette(p,COVER_A,label+' A')
        # Cover colors should actually travel along the visible strands,
        # not just change when a different track is selected.
        get_stops=lambda: p.locator(PULSE).evaluate("e=>[...e.querySelectorAll('linearGradient stop')].map(n=>n.getAttribute('offset'))")
        p.emulate_media(reduced_motion='no-preference')
        p.wait_for_function("document.querySelector('#hero .mw-pulse-art').dataset.motion==='on'")
        first=get_stops();p.wait_for_timeout(1450);second=get_stops()
        assert first!=second and [first[0],first[5],first[6],first[11]]==[second[0],second[5],second[6],second[11]],(first,second)
        p.emulate_media(reduced_motion='reduce')
        p.wait_for_function("document.querySelector('#hero .mw-pulse-art').dataset.motion==='off'")

        assert current_accent(p)==baseaccent,'Artwork Wave mode changed the app chrome accent'
        snap(p,label+'-artwork-wave')
        chrome_neutral(p,label+' Artwork Wave')
        p.locator('[data-nav=library]').click()
        chrome_neutral(p,label+' Artwork while Media')
        select_track(p,mobile,'Multicolor B')
        b=check_palette(p,COVER_B,label+' B')
        assert a!=b,'two different covers produced identical gradient'
        assert current_accent(p)==baseaccent
        # The same track ID may receive a changed cover after import/edit.
        p.locator('[data-nav=library]').click()
        p.evaluate("(u)=>{TRACKS.find(t=>t.t==='Multicolor A'&&t.s==='local').art=u;renderLib()}",ART[1])
        select_track(p,mobile,'Multicolor A')
        again=check_palette(p,COVER_B,label+' replaced A')
        assert again!=a,'stale palette remained after changing cover bytes'
        for name in ['Gray cover','One hue cover','Missing cover']:
            select_track(p,mobile,name);mode_wait(p,'artwork',{'neutral','unavailable'})
            assert_neutral(p,name+' fallback')
        # Prove this synthetic origin is genuinely canvas-tainted.
        proof=p.evaluate("""async u=>{let im=new Image();im.src=u;await im.decode();let c=document.createElement('canvas');c.width=c.height=2;
          let x=c.getContext('2d');x.drawImage(im,0,0,2,2);
          try{x.getImageData(0,0,1,1);return false}catch(e){return e.name==='SecurityError'}}""",TAINT_URL)
        assert proof,'fixture should be canvas-tainted'
        # Existing cover display / existing app decode may request it. Changing
        # Wave appearance must not create another request of its own.
        select_track(p,mobile,'Tainted cover')
        mode_wait(p,'artwork',{'neutral','unavailable'})
        assert_neutral(p,'tainted fallback')
        p.wait_for_timeout(600);before=attempted[TAINT_URL]
        for mode in ('white','accent','artwork','white','artwork'):
            choose(p,mode,mobile,keyboard=False)
            p.wait_for_timeout(100)
        mode_wait(p,'artwork',{'neutral','unavailable'});assert_neutral(p,'tainted toggle fallback')
        p.wait_for_timeout(650)
        assert attempted[TAINT_URL]==before,('Wave performed extra cover request',before,attempted[TAINT_URL])
        # User override is respected; White remains separate from Accent.
        set_appearance(p,'light','blue')
        assert current_accent(p)[0]=='blue' and current_accent(p)[2]=='light',current_accent(p)
        choose(p,'white',mobile);assert_neutral(p,'white under custom accent')
        choose(p,'accent',mobile);mode_wait(p,'accent',{'accent'})
        custom=rgb_css(p,[current_accent(p)[1]])[0];g=gradient(p)
        assert chromatic(custom) and any(chromatic(c) and hd(hue(c),hue(custom))<=30 for c in g),(custom,g)
        # Preserve *both* explicit user theme/accent and Wave preferences.
        choose(p,'artwork',mobile)
        assert current_accent(p)[0]=='blue' and current_accent(p)[2]=='light'
        assert p.evaluate("localStorage.getItem('mw.pulse.color')")=='artwork'
        assert int(p.evaluate("localStorage.getItem('mw.pulse.glow')"))==65
        p.reload();p.wait_for_function('window.MW_LEGACY_READY')
        p.wait_for_function("document.querySelector('#ob').hidden")
        mode_wait(p,'artwork')
        assert current_accent(p)[0]=='blue' and current_accent(p)[2]=='light',current_accent(p)
        p.locator('[data-nav=home]').click()
        open_dialog(p,mobile,keyboard=True)
        assert p.locator(color_selector('artwork')).get_attribute('aria-pressed')=='true'
        assert int(p.locator(RANGE).input_value())==65
        close_dialog(p,keyboard=True)
        assert not errs,errs
        print('PASS',label,'settings keyboard/touch/escape/focus/persistence, true multicolor palette/changed cover, neutral/missing/tainted, no extra cover fetch, separate White/Accent/Artwork, explicit light/blue overrides',flush=True)
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    for mobile in [False,True]:
        try:run(browser,mobile)
        except Exception as e:failures.append((mobile,str(e)));print('FAIL',mobile,e,flush=True);traceback.print_exc()
    browser.close();assert not failures,failures
