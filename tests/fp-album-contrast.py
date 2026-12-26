"""Rendered Album contrast regression, ordinary app entry + original local
embedded raster art / digital silence. Tests Chromium's desktop and Android-
shaped viewports; does not claim a native WebKit/Android device result.
All external networking and WebSockets are blocked.
Usage: python tests/fp-album-contrast.py DIST CHROMIUM [SHOT_DIR]
"""
import io, math, mimetypes, subprocess, sys
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw, ImageStat
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]; HOST='album-contrast.test'
OUT=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if OUT:OUT.mkdir(parents=True,exist_ok=True)
UA='Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36'
def serve(route):
    parsed=urlparse(route.request.url)
    if parsed.hostname!=HOST:return route.abort()
    f=(ROOT/(parsed.path.lstrip('/') or 'index.html')).resolve()
    if ROOT not in f.parents or not f.is_file():return route.fulfill(status=404,body='')
    return route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
# Bright near-white cover and four independently drawn pastel hues.
im=Image.new('RGB',(480,480),(248,247,232));d=ImageDraw.Draw(im)
d.ellipse((25,48,350,380),fill='#e8f4b2')
d.polygon([(200,20),(440,170),(242,444),(73,275)],fill='#acead5')
d.ellipse((172,103,432,362),fill='#f6bdcf')
d.polygon([(80,38),(300,70),(182,200),(30,115)],fill='#bdcbf2')
buf=io.BytesIO();im.save(buf,'PNG')
def safeint(n):return bytes((n>>21&127,n>>14&127,n>>7&127,n&127))
pic=b'\0image/png\0\x03\0'+buf.getvalue()
frame=b'APIC'+len(pic).to_bytes(4,'big')+b'\0\0'+pic
tag=b'ID3\x03\x00\x00'+safeint(len(frame))+frame
mp3=subprocess.check_output(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','80','-c:a','libmp3lame','-b:a','32k','-id3v2_version','0','-f','mp3','pipe:1'])
fixture={'name':'QA Studio - Bright geometry.mp3','mimeType':'audio/mpeg','buffer':tag+mp3}
def luminance(rgb):
    v=[c/255 for c in rgb[:3]]
    a=[x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in v]
    return .2126*a[0]+.7152*a[1]+.0722*a[2]
def contrast(a,b):
    x,y=sorted((luminance(a),luminance(b)));return (y+.05)/(x+.05)
def crop(p,box):
    return Image.open(io.BytesIO(p.screenshot(clip=box))).convert('RGB')
def glyph_contrast(p,sel):
    # Hide only the foreground after sampling its actual paint. Fixed crop
    # and reduced motion keep the background identical between screenshots.
    node=p.locator(sel).first;node.wait_for(state='visible')
    box=node.bounding_box();assert box and box['width']>0 and box['height']>0
    before=crop(p,box)
    old=node.evaluate("""e=>[e.style.getPropertyValue('visibility'),e.style.getPropertyPriority('visibility')]""")
    node.evaluate("e=>e.style.setProperty('visibility','hidden','important')")
    try:behind=crop(p,box)
    finally:node.evaluate("(e,old)=>old[0]?e.style.setProperty('visibility',old[0],old[1]):e.style.removeProperty('visibility')",old)
    assert before.size==behind.size
    pairs=[contrast(a,b) for a,b in zip(before.getdata(),behind.getdata()) if max(abs(x-y) for x,y in zip(a,b))>=24]
    assert len(pairs)>=8,(sel,'no rendered text/icon pixels',len(pairs))
    # Strong glyph cores, not anti-alias fringes. Test screenshot pixels,
    # including parent opacity and composited background, not only CSS color.
    return sorted(pairs)[int(.90*(len(pairs)-1))]
def measure(p,mobile):
    tab='#mfp-tabs [data-pane=queue]' if mobile else '[data-focus-fp=queue]'
    selectors=[('.fpx-tt',3.0),('#fpx-artist',4.5),('#fpcur',4.5),('#fpdur',4.5),(tab,4.5),('.fpx-tb-sm[data-act=shuffle]',3.0),(('#fp-settings-btn' if mobile else '#fpx-mute'),3.0)]
    r={}
    for s,lim in selectors:
        q=glyph_contrast(p,s);r[s]=round(q,2)
        assert q>=lim-.15,(s,q,lim,r)
    return r
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for w,h,mobile in [(1920,1080,False),(800,500,False),(390,844,True)]:
        opts=dict(viewport={'width':w,'height':h},locale='ru-RU',service_workers='block',reduced_motion='reduce')
        if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
        c=b.new_context(**opts);c.route('**/*',serve);c.route_web_socket('**/*',lambda ws:ws.close())
        p=c.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("if(!localStorage.meowave)localStorage.meowave=JSON.stringify({ob:true,lang:'ru',theme:'dark',x:{idle:false}})")
        p.goto('https://'+HOST+'/?mobile='+str(int(mobile)))
        p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files(fixture)
        p.wait_for_function("TRACKS.some(t=>t.s==='local'&&MWLocalArt.get(t)?.startsWith('blob:'))")
        p.locator('#libbody .row .meta b').first.click();p.wait_for_function("S.current?.s==='local'&&S.playing")
        p.locator('#play').click();p.wait_for_function("!S.playing")
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true][data-bg-mode=dynamic]')
        p.wait_for_function("""()=>{const el=document.querySelector('#fp'), cv=el.querySelector('canvas.fp-flow');
            return cv&&getComputedStyle(cv).display!=='none'&&getComputedStyle(cv).visibility==='visible'&&el.style.getPropertyValue('--flow-tint')}""")
        p.locator('#fp-settings-btn').click();assert p.locator('#fp-bg-mode-group [data-bg=dynamic]').get_attribute('aria-pressed')=='true'
        glow=p.locator('#fp-glow-range');glow.scroll_into_view_if_needed();glow.focus();p.keyboard.press('End')
        assert glow.input_value()=='150'
        p.locator('#fpset-close').click();p.wait_for_selector('#fp-settings-popover',state='hidden')
        p.wait_for_function("S.fpGlow===150 && document.querySelector('#fp').dataset.bgMode==='dynamic'")
        p.wait_for_timeout(300)
        # Verify bright color movement remains represented by the real canvas,
        # rather than changing the user's choice to a solid/disabled background.
        assert p.locator('#fp .fp-flow').is_visible()
        assert p.locator('#fp .fp-vignette').evaluate("e=>getComputedStyle(e).pointerEvents")=='none'
        data=measure(p,mobile)
        img=Image.open(io.BytesIO(p.screenshot())).convert('RGB')
        colors=[img.getpixel((round(w*x),round(h*y))) for x,y in [(.10,.30),(.90,.30),(.08,.70),(.92,.70)]]
        assert any(max(rgb)-min(rgb)>20 for rgb in colors),('album canvas lost its colors',colors)
        if OUT:
            try:p.locator('#toasts .toast').first.wait_for(state='hidden',timeout=6500)
            except Exception:pass
            p.screenshot(path=str(OUT/f'{w}-{h}-album-max.png'))
        # Explicit OLED remains available and does not inherit the dark shade.
        p.locator('#fp-settings-btn').click();p.locator('#fp-bg-mode-group [data-bg=black]').click()
        p.wait_for_function("document.querySelector('#fp').dataset.bgMode==='black' && getComputedStyle(document.querySelector('#fp .fp-flow')).display==='none'")
        assert p.locator('#fp .fp-vignette').is_hidden()
        p.locator('#fpset-close').click()
        assert not errors,errors
        print(w,h,'actual pixels at max Album brightness:',data,'canvas color samples:',colors,'OLED preserved: PASS',flush=True)
        c.close()
    b.close()
