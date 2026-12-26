"""Compact Sleeve actual UI: original geometric art, generated silence and original text.
Usage: python tests/fp-sleeve-layout.py DIST CHROMIUM [SCREENSHOT_DIR]
"""
import io, math, sys, mimetypes, subprocess
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='player-sleeve.test'
shots=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots:shots.mkdir(parents=True,exist_ok=True)
def route(r):
    u=urlparse(r.request.url)
    if u.hostname!=host:return r.abort()
    f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or root not in f.parents:return r.fulfill(status=404,body='')
    return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def safeint(n):return bytes((n>>21&127,n>>14&127,n>>7&127,n&127))
def frame(kind,payload):return kind+len(payload).to_bytes(4,'big')+b'\0\0'+payload
def art(palette,seed):
    im=Image.new('RGB',(480,480));pix=im.load();low,high=palette
    for y in range(480):
        for x in range(480):
            t=max(0,min(1,.35+.38*math.sin(x/155+y/200+seed)+.26*(1-y/480)))
            pix[x,y]=tuple(round(low[i]+t*(high[i]-low[i])) for i in range(3))
    dr=ImageDraw.Draw(im);cx=240+30*seed;cy=170+18*seed
    for n in range(15,0,-1):
        alpha=n/15;r=52+n*7;col=tuple(round(low[i]+(.35+.2*(1-alpha))*(high[i]-low[i])) for i in range(3))
        dr.ellipse((cx-r,cy-r,cx+r,cy+r),outline=col,width=1)
    dr.ellipse((cx-48,cy-48,cx+48,cy+48),fill=(205,210,204));dr.polygon([(0,302),(90,224),(160,290),(240,246),(362,312),(480,264),(480,480),(0,480)],fill=low)
    for y in range(340,470,11):dr.line((0,y,480,y-8),fill=tuple(round((x+y2)/2) for x,y2 in zip(low,high)),width=1)
    b=io.BytesIO();im.save(b,'PNG');return b.getvalue()
silence=subprocess.check_output(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','80','-c:a','libmp3lame','-b:a','32k','-id3v2_version','0','-f','mp3','pipe:1']);files=[]
for i,(title,palette) in enumerate([('Тихий берег',((17,27,42),(68,106,108))),('Дальний свет',((27,27,42),(91,102,125))),('Лунное стекло',((31,22,32),(118,82,88)))]):
    pic=b'\0image/png\0\x03\0'+art(palette,i)
    tags=frame(b'APIC',pic)+frame(b'TIT2',b'\x01'+title.encode('utf-16'))+frame(b'TPE1',b'\x01'+'Meowave Studio'.encode('utf-16'))
    files.append({'name':'Meowave Studio - '+title+'.mp3','mimeType':'audio/mpeg','buffer':b'ID3\x03\x00\x00'+safeint(len(tags))+tags+silence})
def rect(p,sel):
    b=p.locator(sel).first.bounding_box();assert b and b['width']>0 and b['height']>0,(sel,b);return b
def contains(a,b,tol=2):return a['x']-tol<=b['x'] and a['y']-tol<=b['y'] and b['x']+b['width']<=a['x']+a['width']+tol and b['y']+b['height']<=a['y']+a['height']+tol
def disjoint(a,b,tol=1):return a['x']+a['width']<=b['x']+tol or b['x']+b['width']<=a['x']+tol or a['y']+a['height']<=b['y']+tol or b['y']+b['height']<=a['y']+tol
def screenshot(p,name):
    if shots:p.screenshot(path=str(shots/(name+'.png')),animations='disabled')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for w,h,mobile in ((800,500,False),(1024,768,False),(1366,800,False),(1920,1080,False),(320,640,True),(390,844,True)):
        c=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,locale='ru-RU',service_workers='block',reduced_motion='reduce')
        c.route('**/*',route);c.route_web_socket('**/*',lambda ws:ws.close())
        p=c.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("if(!localStorage.meowave)localStorage.meowave=JSON.stringify({ob:true,lang:'ru',x:{idle:false},fpBgMode:'dynamic',lite:true});")
        p.goto('https://'+host+'/?mobile='+str(int(mobile)));p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.locator('#rail [data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files(files)
        p.wait_for_function("TRACKS.filter(t=>t.s==='local').length===3 && TRACKS.filter(t=>t.s==='local').every(t=>MWLocalArt.get(t)?.startsWith('blob:'))")
        p.locator('#libbody .row .meta b').first.click();p.wait_for_function("S.playing && A.audio.duration>70")
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true][data-bg-mode=dynamic]')
        p.wait_for_function("!!document.querySelector('#fp .fp-flow') && document.querySelector('#fpx-cover .fpx-img')?.style.backgroundImage")
        p.evaluate("""()=>{LYRICS.set(trackKey(S.current),{state:'done',source:'custom',synced:true,lines:['Над водой уходит свет','Ночь касается песка','Сохрани в тишине этот миг','Я слышу только ветер','Тёплый круг луны','Далёкий свет за горизонтом','Медленный шаг к рассвету','Всё ещё рядом'].map((text,i)=>({text,at:5+i*8}))});lyricRevision++;fpxIsland();}""")
        nav='#mfp-tabs' if mobile else '.focus-fp-tabs';tab=lambda which:nav+' [data-pane='+which+']' if mobile else nav+' [data-focus-fp='+which+']'
        p.wait_for_selector(nav);assert p.locator(nav+' button').count()==2 and p.locator(nav+' [aria-pressed=true]').count()==0
        top=rect(p,'.fpx-top');bar=rect(p,nav);artbox=rect(p,'.fpx-art');panel=rect(p,'.fpx-panel');body=rect(p,'.fpx-body')
        assert contains(top,bar) and bar['height']<=46 and disjoint(bar,panel),(w,top,bar,panel)
        assert disjoint(artbox,panel) and contains(body,artbox) and contains(body,panel);assert artbox['width']<=(281 if mobile else 321),(w,artbox)
        if mobile:
            assert artbox['y']+artbox['height']<=panel['y']+1
            header=[rect(p,sel) for sel in ('#fpclose',tab('lyrics'),tab('queue'),'#fpx-aux-toggle','#fp-eq-btn','#fp-settings-btn')]
            assert all(b['width']>=43.5 and b['height']>=43.5 and b['x']>=-1 and b['x']+b['width']<=w+1 for b in header),(w,header)
            assert all(disjoint(a,b) for i,a in enumerate(header) for b in header[i+1:]),(w,header)
            p.locator('#fpx-aux-toggle').click();assert p.locator('#fp-sleep-btn').is_visible() and p.locator('#fp-sp-btn').is_visible()
            p.keyboard.press('Escape');assert not p.locator('#fp-sleep-btn').is_visible()
        else:assert artbox['x']+artbox['width']<=panel['x']+1,(w,artbox,panel)
        assert p.locator('#fpc .fpx-play').evaluate("e=>e.getBoundingClientRect().width")<=48.5
        title=p.locator('.fpx-title').evaluate("e=>parseFloat(getComputedStyle(e).fontSize)");assert title<=(22 if mobile else 28),(w,title)
        p.evaluate('seekSeconds(16)');p.wait_for_function("!Array.from(document.querySelectorAll('.toast')).some(t=>t.getClientRects().length && getComputedStyle(t).opacity!=='0')",timeout=7000);screenshot(p,f'{w}-player')
        p.locator('.fpx-play').click();p.wait_for_function("!S.playing")
        p.locator(tab('queue')).click();p.wait_for_selector('#fpq',state='visible');assert p.locator(tab('queue')).get_attribute('aria-pressed')=='true'
        p.locator(tab('queue')).click();p.wait_for_selector('.fpx-side',state='hidden');p.locator(tab('queue')).click();p.wait_for_selector('#fpq',state='visible')
        assert not p.locator('#fplyr').is_visible();side=rect(p,'.fpx-side');assert contains(body,side)
        if not mobile:
            assert 287<=side['width']<=345.5,(w,side);assert p.locator('#fpx-divider').is_visible();assert 47<=rect(p,'#fpq .fpq-row')['height']<=54
        else:
            assert 47<=rect(p,'#fpq .fpq-row')['height']<=64
            assert rect(p,'.fpx-player')['height']<=82 and p.locator('.fpx-transport button:visible').count()==1
        assert rect(p,'#fpq .fpq-row .fpq-art')['width']<=40;screenshot(p,f'{w}-queue')
        p.locator(tab('lyrics')).click();p.wait_for_selector('#fplyr',state='visible');p.wait_for_selector('#fplyr p[data-i]');assert not p.locator('#fpq').is_visible()
        assert disjoint(rect(p,'.fpx-pane-head'),rect(p,'#fplyr'));font=p.locator('#fplyr p[data-i]').first.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)");assert font<=(20.2 if mobile else 22.2),(w,font);screenshot(p,f'{w}-lyrics')
        line=p.locator('#fplyr p[data-i]').first;op=lambda sel:float(p.locator(sel).first.evaluate("e=>getComputedStyle(e).opacity"))
        p.wait_for_selector('#fplyr p[data-near=far]');assert 1==op('#fplyr p[data-on=true]')>op('#fplyr p[data-near="1"]')>op('#fplyr p[data-near=far]')>=.74
        p.locator('#fp-settings-btn').click();p.wait_for_selector('#fp-settings-popover[data-open=true]')
        p.locator('#fp-fill-mode-group [data-fill=off]').click();assert p.locator('#fplyr').get_attribute('data-karaoke')=='off';assert p.locator('#fplyr p[data-near=far]').first.evaluate("e=>getComputedStyle(e).webkitTextFillColor")=="rgb(255, 255, 255)"
        p.locator('#fp-fill-mode-group [data-fill=karaoke]').click();slider=p.locator('#fp-lysize-range');sizes=[]
        for val in (24,44,88):
            slider.fill(str(val));size=line.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)");sizes.append(size)
            assert abs(float(p.locator('#fp-lysize-val').inner_text().removesuffix('px'))-size)<.6,(w,size)
            assert p.locator('#fplyr').evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert sizes[0]+3<sizes[1] and sizes[1]+8<sizes[2],(w,sizes)
        assert disjoint(rect(p,'.fpx-pane-head'),rect(p,'#fplyr')) and disjoint(rect(p,'.fpx-side'),rect(p,'.fpx-player'))
        p.locator('#fpset-close').click()
        if not mobile:
            div=p.locator('#fpx-divider');opacity=lambda:float(div.evaluate("e=>getComputedStyle(e,'::before').opacity"))
            p.locator('.fpx-title').click();p.mouse.move(10,70);assert opacity()==0;div.hover();assert opacity()==1;p.mouse.move(10,70);assert opacity()==0
            div.focus();p.keyboard.press('ArrowRight');assert opacity()==1
            p.locator('#fp-settings-btn').click();p.wait_for_selector('#fp-settings-popover[data-open=true]');p.locator('#fp-divider-line-sw').click();assert p.locator('html').get_attribute('data-divider-line')=='false'
            p.locator('#fpset-close').click();div.hover();assert opacity()==0;before=int(div.get_attribute('aria-valuenow'))
            div.focus();p.keyboard.press('End');after=int(div.get_attribute('aria-valuenow'))
            if before==after:p.keyboard.press('Home');after=int(div.get_attribute('aria-valuenow'))
            assert before!=after and opacity()==0;b=rect(p,'#fpx-divider');x=b['x']+b['width']/2;y=b['y']+b['height']/2
            direction=1 if after==int(div.get_attribute('aria-valuemax')) else -1;p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+direction*48,y,steps=6);p.mouse.up();assert abs(int(div.get_attribute('aria-valuenow'))-after)>8 and opacity()==0
        p.locator('#fpx-pane-close').click();p.wait_for_selector('.fpx-side',state='hidden');assert p.locator('.fpx-transport button:visible').count()==5
        p.locator(tab('lyrics')).focus();p.keyboard.press('End');assert p.locator(tab('queue')).evaluate('e=>e===document.activeElement');p.keyboard.press('Enter');p.wait_for_selector('#fpq',state='visible');p.keyboard.press('Escape');p.wait_for_selector('.fpx-side',state='hidden')
        p.locator('#fp-settings-btn').click();p.wait_for_selector('#fp-settings-popover[data-open=true]');assert p.locator('#fp-bg-mode-group [data-bg=dynamic]').get_attribute('aria-pressed')=='true';p.locator('#fpset-close').click()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1") and not errors,errors
        p.wait_for_function("JSON.parse(localStorage.meowave).ly.size===88")
        if not mobile:p.wait_for_function("JSON.parse(localStorage.meowave).x.dividerLine===false")
        p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached');assert p.evaluate("S.ly.size===88")
        if not mobile:assert p.locator('html').get_attribute('data-divider-line')=='false'
        print(f'{w}x{h} compact layout, two toggles, real seek/play, lyrics contrast/size {sizes}, divider/prefs PASS',flush=True);c.close()
    browser.close()
