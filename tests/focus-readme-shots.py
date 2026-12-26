"""Generate real Focus README previews with original procedural SVG cover art and silent WAV files.

Usage: python tests/focus-readme-shots.py DIST CHROMIUM OUTPUT_DIRECTORY
Requires Python Playwright and Pillow. Never use a signed-in profile or fetch
remote music/art. Album art in these screenshots is generated fixture data.
"""
from math import *
import base64, io, mimetypes, sys, wave
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright
def art(which,hero=False):
    colors=[('#0d1311','#9e9d86','#e5e0bb','#32382a'),('#181514','#98685b','#e6bca5','#372520'),('#16191a','#798b8c','#d0dfdb','#313e3e'),('#171415','#a493a2','#dfccd5','#3c333c'),('#161714','#8d975c','#d7d9a8','#33382a')]
    dark,mid,light,base=colors[which%5]
    # Original procedural cover illustrations: etched ribbons, paper texture, gallery-scale curves
    w=600
    s=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
    <defs>
      <radialGradient id="bg"><stop stop-color="{base}"/><stop offset="1" stop-color="{dark}"/></radialGradient>
      <linearGradient id="line" x1="0" x2="1" y1="0" y2="1"><stop stop-color="{dark}"/><stop offset=".18" stop-color="{light}"/><stop offset=".58" stop-color="{mid}"/><stop offset=".89" stop-color="{light}"/><stop offset="1" stop-color="{base}"/></linearGradient>
      <filter id="noise"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
    </defs><rect width="600" height="600" fill="url(#bg)"/>
    <g fill="none" stroke="url(#line)">'''
    if which in [0,2]:
      for i in range(72):
        r=62+i*2.35
        pts=[]
        for j in range(181):
          t=j/180*tau
          d=r*(1+0.125*sin(3*t+i*.043)+0.085*cos(2*t+i*.065))
          x=300+d*cos(t+which*.16)*1.12+23*cos(i*.042)
          y=300+d*sin(t+.18)*.96+13*sin(i*.051)
          x+=26*sin(y*.008+i*.025)
          pts.append(f'{x:.2f} {y:.2f}')
        s+=f'<path d="M{" L".join(pts)} Z" opacity="{.31+i/150:.2f}" stroke-width="{1.0+(i%6==0)*.7}"/>'
    elif which==1:
      for i in range(78):
        pts=[]
        for x in range(-20,630,6):
          y=65+i*6.2+40*sin(x/75+i*.045)+31*cos(x/110-i*.032)+95*exp(-((x-280)/150)**2)*sin(i*.042)
          pts.append(f'{x} {y:.2f}')
        s+=f'<path d="M{" L".join(pts)}" opacity="{.35+i/180:.2f}" stroke-width="1.15"/>'
    elif which==3:
      for i in range(52):
        pts=[]
        for j in range(140):
          t=j/139*2.4*pi
          r=200-i*3.1+12*cos(t*3+i*.2)
          x=300+r*cos(t+.11*i)
          y=315+r*.78*sin(t+.11*i)
          pts.append(f'{x:.1f} {y:.1f}')
        s+=f'<path d="M{" L".join(pts)}" opacity=".8" stroke-width="1.2"/>'
    else:
      for i in range(35):
        d=i*6.2
        s+=f'<rect x="{70+d:.1f}" y="{70+d:.1f}" width="{460-d*2:.1f}" height="{460-d*2:.1f}" rx="{10+i*2}" transform="rotate({-17+i*.8} 300 300)" opacity=".7" stroke-width="1.4"/>'
    s+='</g>'
    s+=f'''<rect width="600" height="600" filter="url(#noise)" opacity=".13" style="mix-blend-mode:soft-light"/>'''
    if not hero:s+=f'''
    <g fill="none" stroke="{light}" opacity=".44" stroke-width="1"><path d="M26 50V26H50M550 26h24v24M574 550v24h-24M50 574H26v-24"/><circle cx="300" cy="300" r="248" stroke-dasharray="1 9"/></g>
    <g fill="{light}" opacity=".8" font-family="sans-serif" font-size="12" letter-spacing="3"><text x="40" y="46">M E O W A V E</text><text x="40" y="562">STUDIO / 0{which+1}</text><text x="560" text-anchor="end" y="562">AUDIO</text></g>'''
    s+='</svg>'
    return 'data:image/svg+xml;base64,'+base64.b64encode(s.encode()).decode()


DIST=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]; OUT=Path(sys.argv[3]).resolve(); OUT.mkdir(parents=True,exist_ok=True)
UA='Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'
TRACKS_FIXTURE=[('Meowave Studio','После тишины',204),('Meowave Studio','Медленный свет',186),('North Studio','Дальний берег',222),('North Studio','Окна в сумерках',192),('Meowave Studio','Тёплый шум',156)]

def serve(r):
    u=urlparse(r.request.url)
    if u.hostname!='meowave.test':return r.abort()
    p=(DIST/(u.path.lstrip('/') or 'index.html')).resolve()
    if not p.is_relative_to(DIST) or not p.is_file():return r.fulfill(status=404,body='')
    return r.fulfill(path=p,content_type=mimetypes.guess_type(p)[0] or 'application/octet-stream')

def silence(seconds):
    x=io.BytesIO()
    with wave.open(x,'wb') as w:
        w.setparams((1,2,8000,0,'NONE','not compressed')); w.writeframes(bytes(16000*seconds))
    return x.getvalue()

def shot(p,name):
    p.wait_for_timeout(250)
    # Encoding only: no compositing, markup editing, or concept overlays.
    Image.open(io.BytesIO(p.screenshot(animations='disabled'))).convert('RGB').save(OUT/(name+'.webp'),format='WEBP',quality=90,method=6)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for mobile in [False,True]:
        width,height=(390,844) if mobile else (1440,900)
        opts=dict(viewport={'width':width,'height':height},service_workers='block',locale='ru-RU',timezone_id='UTC',device_scale_factor=1,reduced_motion='reduce')
        if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
        ctx=browser.new_context(**opts);ctx.route('**/*',serve)
        page=ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.set_default_timeout(12000)
        page.goto('https://meowave.test/?mobile='+('1' if mobile else '0'))
        page.wait_for_function("window.MW_LEGACY_READY && document.documentElement.dataset.focusReady==='true'")
        for step in range(5):
            page.wait_for_function("i=>document.querySelector('#ob').dataset.step===String(i)",arg=step);page.locator('#obnext').click()
        page.wait_for_function("document.querySelector('#ob').hidden")
        page.locator('[data-nav=library]').click()
        page.locator('#libtabs [data-tab=loc]').click()
        with page.expect_file_chooser() as picker:page.locator('#pulse-add-files').click()
        picker.value.set_files([dict(name=f'{artist} - {title}.wav',mimeType='audio/wav',buffer=silence(dur)) for artist,title,dur in TRACKS_FIXTURE])
        page.wait_for_function("TRACKS.filter(x=>x.s==='local').length===5")
        covers=page.evaluate("""async(data)=>await Promise.all(data.map(async url=>{
          const im=new Image();im.src=url;await im.decode();const c=document.createElement('canvas');c.width=c.height=480;c.getContext('2d').drawImage(im,0,0,480,480);return c.toDataURL('image/png');
        }))""",[art(i) for i in range(len(TRACKS_FIXTURE))])
        # Enrich only the original fixture file objects, just as a tag reader would.
        page.evaluate("""([covers,fixtures])=>{for(const t of TRACKS.filter(x=>x.s==='local')){const i=fixtures.findIndex(x=>x[1]===t.t);if(i>=0){t.art=covers[i];t.d=fixtures[i][2]}};renderLib()}""",[covers,TRACKS_FIXTURE])
        page.locator('[data-nav=home]').click();page.locator('#start').click()
        page.wait_for_function("S.playing && S.current.s==='local' && !A.audio.paused && queue.length>0")
        page.wait_for_timeout(1000)
        # Wait for the ordinary import feedback to disappear, not hide DOM.
        try: page.locator('#toasts .toast').first.wait_for(state='hidden',timeout=6500)
        except Exception: pass
        suffix='android' if mobile else 'desktop'
        queued=page.locator('.focus-wave-next-media').bounding_box()
        assert queued and queued['width']>=120 and queued['height']>=44,('Queued recording must be visible',queued)
        shot(page,'focus-next-wave-'+suffix)
        page.locator('[data-nav=library]').click();page.locator('#libtabs [data-tab=loc]').click()
        shot(page,'focus-next-media-'+suffix)
        page.locator('#expand').click();page.wait_for_function("document.querySelector('#fp').dataset.open==='true'")
        shot(page,'focus-next-player-'+suffix)
        page.evaluate('closeFP()');page.locator('#nav-more-btn').click();page.locator('[data-focus-nav=settings]').wait_for(state='visible')
        shot(page,'focus-next-more-'+suffix)
        if mobile:
            page.locator('[data-focus-nav=settings]').click();page.locator('#settabs [data-stab=look]').click()
            page.locator('#settings-wave-look').scroll_into_view_if_needed();page.locator('#settings-wave-look').click()
            page.locator('[aria-label="Вид волны"],.pulse-look-panel').filter(visible=True).first.wait_for(state='visible',timeout=10000)
            shot(page,'focus-next-wave-look-android')
        assert not errs,errs
        print('CAPTURED actual Focus UI',suffix,flush=True)
        ctx.close()
    browser.close()
