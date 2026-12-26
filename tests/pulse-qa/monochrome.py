"""Rendered screenshot readability and monochrome diagnostics, no external traffic.
Uses empty Wave and locally generated silence in Media; excludes intentional album
art from grayscale measurements. Not a complete accessibility certification.
"""
import io, math, statistics, base64
from PIL import Image,ImageDraw
from interface import *
VIOLATIONS=[]
def decode_image(raw):return Image.open(io.BytesIO(raw)).convert('RGB')
def luminance(rgb):
    r=[]
    for q in rgb:
        v=q/255;r.append(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4)
    return r[0]*.2126+r[1]*.7152+r[2]*.0722
def contrast(a,b):
    x,y=sorted((luminance(a),luminance(b)));return (y+.05)/(x+.05)
def pct(vals,q):
    vals=sorted(vals);return vals[max(0,min(len(vals)-1,round((len(vals)-1)*q)))] if vals else None
def sample_contrast(p,selector,minimum=4.5):
    n=p.locator(selector).first
    n.wait_for(state='visible')
    n.evaluate("e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})")
    fg=n.evaluate("""e=>{let c=document.createElement('canvas');c.width=c.height=1;
       let x=c.getContext('2d',{willReadFrequently:true});x.fillStyle=getComputedStyle(e).color;
       x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data]}""")[:3]
    before=decode_image(n.screenshot(animations='disabled'))
    orig=n.evaluate("""e=>({v:e.style.getPropertyValue('color'),p:e.style.getPropertyPriority('color')})""")
    n.evaluate("e=>e.style.setProperty('color','transparent','important')")
    try:behind=decode_image(n.screenshot(animations='disabled'))
    finally:n.evaluate("(e,old)=>old.v?e.style.setProperty('color',old.v,old.p):e.style.removeProperty('color')",orig)
    if before.size!=behind.size:raise AssertionError((selector,before.size,behind.size))
    pairs=[]
    for a,b in zip(before.getdata(),behind.getdata()):
        if max(abs(x-y) for x,y in zip(a,b))<20:continue
        # Glyph core pixels avoid overstating antialias fringe as poor color.
        dist=math.sqrt(sum((x-y)**2 for x,y in zip(a,fg)))
        pairs.append((dist,contrast(a,b)))
    pairs.sort(key=lambda v:v[0])
    cores=[r for d,r in pairs if d<=26]
    if len(cores)<10:
        cores=[r for d,r in pairs[:max(1,int(len(pairs)*.16))]]
    assert cores,(selector,'could not isolate any rendered glyph')
    low=pct(cores,.05);med=pct(cores,.50)
    print('PIXEL_CONTRAST',selector,'5th percentile',round(low,2),'median',round(med,2),'n=',len(cores),'threshold',minimum,flush=True)
    if low<minimum-.12:VIOLATIONS.append(('contrast',selector,low,minimum))
def monochrome(p,selector,label,exclude='',strict=True):
    p.wait_for_function("document.fonts.status==='loaded'")
    raw=p.screenshot(animations='disabled');img=decode_image(raw)
    box=p.locator(selector).bounding_box(); vp=p.viewport_size
    dpr=img.width/vp['width']
    l=max(0,int(box['x']*dpr));t=max(0,int(box['y']*dpr));r=min(img.width,math.ceil((box['x']+box['width'])*dpr));b=min(img.height,math.ceil((box['y']+box['height'])*dpr))
    # Ignore original colored cover rectangles when checking chrome.
    if exclude:
        draw=ImageDraw.Draw(img)
        for rect in p.locator(exclude).evaluate_all("es=>es.filter(e=>e.getClientRects().length).map(e=>{let r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})"):
            draw.rectangle(tuple(round(q*dpr) for q in rect),fill=(0,0,0))
    colors=[max(rgb)-min(rgb) for rgb in img.crop((l,t,r,b)).getdata()]
    nonmono=sum(x>12 for x in colors)/max(1,len(colors))
    print('MONOCHROME',label,'p95 channel spread',pct(colors,.95),'p99',pct(colors,.99),'colored >12 spread:',round(nonmono*100,2),'%',flush=True)
    # The diagnostics include actual gradients and anti-aliased UI text.
    # Slight near-neutral tint and isolated service icons are allowed.
    if strict and nonmono>=.025:VIOLATIONS.append(('grayscale',label,nonmono))
def run(browser,w,h,mobile):
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=2,reduced_motion='reduce',service_workers='block',locale='ru-RU')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts);ctx.route('**/*',route)
    p=ctx.new_page();p.set_default_timeout(6500)
    label=('android' if mobile else 'desktop')+f'-{w}x{h}'
    try:
        p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'))
        p.wait_for_function('window.MW_LEGACY_READY')
        for s in range(5):p.locator('#obnext').click()
        p.wait_for_function("document.querySelector('#ob').hidden")
        # No albums/artwork/provider data: only the default app palette.
        snap(p,label+'-monochrome-wave')
        monochrome(p,'#v-home',label+'-Wave')
        for sel,lim in [('#hero-t',3),('#hero-s',4.5),('#wavehint',4.5),('#start span:not(.material-symbols-rounded)',4.5)]:
            if visible(p,sel) and p.locator(sel).first.text_content().strip():sample_contrast(p,sel,lim)
        if visible(p,'.navbtn[aria-current="true"] .nav-icon-box .material-symbols-rounded'):
            sample_contrast(p,'.navbtn[aria-current="true"] .nav-icon-box .material-symbols-rounded',3.0)
        import_files(p,mobile)
        try:p.locator('#toasts .toast').first.wait_for(state='hidden',timeout=6500)
        except Exception:pass
        snap(p,label+'-monochrome-media')
        monochrome(p,'#v-library',label+'-Media')
        for sel,lim in [('#pulse-add-files span:not(.material-symbols-rounded)',4.5),('#libbody .row .meta b',4.5),('#libbody .row .meta span',4.5)]:
            if visible(p,sel): sample_contrast(p,sel,lim)
        # A diagnostic original colored bitmap is assigned as local metadata;
        # its actual pixels must stay colored, but default chrome must not
        # become an album-derived colored wash or hide Pulse.
        cover=Image.new('RGB',(48,48),(240,40,20))
        d=ImageDraw.Draw(cover);d.rectangle((24,0,47,47),fill=(22,90,240))
        stream=io.BytesIO();cover.save(stream,format='PNG')
        uri='data:image/png;base64,'+base64.b64encode(stream.getvalue()).decode()
        p.evaluate("(u)=>{TRACKS.find(t=>t.s==='local').art=u;renderLib()}",uri)
        p.locator('#libbody .row').first.locator('.meta b').click()
        p.wait_for_function("S.current.art?.startsWith('data:image/png') && S.playing")
        p.locator('[data-nav=home]').click();p.wait_for_timeout(500)
        if not p.locator('.mw-pulse-art').is_visible(): VIOLATIONS.append(('Wave hidden on colored cover',label))
        snap(p,label+'-monochrome-color-cover-wave')
        monochrome(p,'#v-home',label+'-Wave/color cover',exclude='.art,.mw-current-cover,.mw-current-cover img')
        open_player(p,mobile);snap(p,label+'-monochrome-color-cover-player')
        monochrome(p,'#fp',label+'-Player/color cover',exclude='#fpx-cover,.fpx-img,.art,.cover')
        for sel,lim in [('.fpx-title .fpx-tt',3),('#fpx-artist',4.5)]:
            if visible(p,sel):sample_contrast(p,sel,lim)
        p.evaluate("closeFP()")
        p.locator('[data-nav=library]').click();p.wait_for_timeout(300)
        snap(p,label+'-monochrome-color-cover-media')
        monochrome(p,'#v-library',label+'-Media/color cover',exclude='.art,.mw-current-cover,.mw-current-cover img')
        overflow(p)
        print('COMPLETE rendered grayscale and key text samples',label,flush=True)
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    for case in [(320,640,True),(390,844,True),(1366,800,False)]:
        try:run(browser,*case)
        except Exception as e:failures.append((case,str(e)));print('FAIL',case,e,flush=True);traceback.print_exc()
    browser.close();assert not (failures+VIOLATIONS),failures+VIOLATIONS
