"""Fullscreen exclusive tabs, genuine pointer/keyboard divider, saved fraction,
and clipped pane geometry using local synthetic art, silence and original text.
Desktop zoom matrix uses CSS viewport at physical-size/zoom and matching DPR,
not a claim of native WebKit zoom testing.
Usage: python tests/fp-split-layout.py DIST CHROMIUM [SCREENSHOT_DIR]
"""
import mimetypes,sys,tempfile,subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='fullscreen-split.test'
out=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if out:out.mkdir(parents=True,exist_ok=True)
def route(r):
    u=urlparse(r.request.url)
    if u.hostname!=host:return r.abort()
    f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or root not in f.parents:return r.fulfill(status=404,body='')
    return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def rect(p,sel):
    b=p.locator(sel).bounding_box()
    assert b and b['width']>=0 and b['height']>=0,(sel,b)
    return b
def contain(outer,inner,tol=2):
    return outer['x']-tol<=inner['x'] and outer['y']-tol<=inner['y'] and inner['x']+inner['width']<=outer['x']+outer['width']+tol and inner['y']+inner['height']<=outer['y']+outer['height']+tol
def disjoint(a,b,tol=2):
    return a['x']+a['width']<=b['x']+tol or b['x']+b['width']<=a['x']+tol or a['y']+a['height']<=b['y']+tol or b['y']+b['height']<=a['y']+tol
def select(p,pane):
    active=p.locator('[data-focus-fp][aria-pressed=true]')
    if pane=='stage':
        if active.count():active.click()
    else:
        toggle=p.locator('[data-focus-fp='+pane+']')
        if toggle.get_attribute('aria-pressed')!='true':toggle.click()
    p.wait_for_function("pane=>document.querySelector('.fpx').dataset.layout===(pane==='stage'?'stage':'lyrics') && (pane==='stage'||document.querySelector('[data-focus-fp='+pane+']').getAttribute('aria-pressed')==='true')",arg=pane)
    assert p.locator('[data-focus-fp][aria-pressed=true]').count()==(pane!='stage')
    assert p.locator('#fpq').is_visible()==(pane=='queue')
    assert p.locator('#fplyr').is_visible()==(pane=='lyrics')
    assert p.locator('.fpx-side').is_visible()==(pane!='stage')
def geometry(p,pane):
    body=rect(p,'.fpx-body');panel=rect(p,'.fpx-panel');player=rect(p,'.fpx-player')
    assert contain(body,panel) and contain(player,panel),(pane,body,panel,player)
    assert contain(body,rect(p,'.fpx-transport')) and contain(panel,rect(p,'.fpx-seek'))
    assert disjoint(panel,rect(p,'.focus-fp-tabs'))
    if p.locator('.fpx-art').is_visible():
        art=rect(p,'.fpx-art')
        assert abs(art['width']-art['height'])<2 and disjoint(art,panel),(pane,art,panel)
        assert contain(player,art),(pane,player,art)
    if pane!='stage':
        side=rect(p,'.fpx-side')
        assert contain(body,side) and disjoint(player,side),(pane,body,player,side)
        if pane=='lyrics':
            ly=rect(p,'#fplyr')
            assert ly['height']>=10 and contain(side,ly),(pane,side,ly)
            if p.locator('.fpx-side>.lyr-header').is_visible():
                header=rect(p,'.fpx-side>.lyr-header')
                assert contain(side,header) and disjoint(ly,header),(side,ly,header)
            assert p.evaluate("Math.max(...Array.from(document.querySelectorAll('#fplyr p')).map(e=>parseFloat(getComputedStyle(e).fontSize)))")<=36.5
            assert p.evaluate("document.getElementById('fplyr').scrollWidth<=document.getElementById('fplyr').clientWidth+1")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
def verify_divider(p):
    d=p.locator('#fpx-divider')
    value=lambda:float(d.get_attribute('aria-valuenow'))
    bounds=[float(d.get_attribute(n)) for n in ('aria-valuemin','aria-valuemax')]
    assert bounds[0]<=value()<=bounds[1] and d.get_attribute('aria-label') in ('Размер боковой панели','Side panel width')
    b=d.bounding_box();x,y=b['x']+b['width']/2,b['y']+b['height']/2
    v=value(); direction=-1 if v<bounds[1]-10 else 1
    p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+direction*48,y,steps=6);p.mouse.up()
    assert abs(value()-v)>8,(v,value(),bounds)
    assert abs(value()-rect(p,'.fpx-side')['width'])<2
    d.focus();p.keyboard.press('Home');assert value()==bounds[0]
    p.keyboard.press('End');assert value()==bounds[1]
    p.keyboard.press('ArrowRight');assert value()<bounds[1]
    p.keyboard.press('ArrowLeft');assert value()==bounds[1]
    p.keyboard.press('ArrowRight'); return value()
with tempfile.TemporaryDirectory() as td,sync_playwright() as pw:
    subprocess.run([sys.executable,str(Path(__file__).with_name('local-art-fixtures.py')),td],check=True)
    b=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for zoom in (0.8,1,1.25,1.5):
        ctx=b.new_context(viewport={'width':1366,'height':800},device_scale_factor=zoom,locale='ru-RU',service_workers='block',reduced_motion='reduce')
        ctx.route('**/*',route);p=ctx.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        # Preserve a previously-enabled legacy stage queue and an explicit
        # background preference. Native-shaped desktop, no service calls.
        p.add_init_script("""if(!localStorage.meowave)localStorage.meowave=JSON.stringify({ob:true,fpMode:'stage',fpBgMode:'dynamic',lite:true,x:{idle:false,cz:{a:{fpStageQueue:1},d:{},l:{}}}});""")
        p.goto('https://'+host+'/?mobile=0');p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        assert p.evaluate("!document.documentElement.hasAttribute('data-mobile')")
        p.locator('#rail [data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files([str(Path(td)/i) for i in ['Diagnostic - Stripes.mp3','Diagnostic - Front.flac','v24.mp3']])
        p.wait_for_function("TRACKS.filter(t=>t.s==='local').length===3 && TRACKS.filter(t=>t.s==='local').every(t=>MWLocalArt.get(t)?.startsWith('blob:'))")
        p.locator('#libbody .row').filter(has_text='Stripes').locator('.meta b').click()
        p.wait_for_function("S.current?.s==='local' && S.playing")
        p.locator('#play').click();p.wait_for_function("!S.playing")
        p.locator('#expand').click();p.wait_for_selector('#fp[data-open=true]')
        # A missing-text tab must not unexpectedly launch the search dialog.
        p.evaluate("LYRICS.set(trackKey(S.current),{state:'done',source:'custom',synced:false,lines:[]});lyricRevision++")
        select(p,'lyrics');assert p.locator('#lygenius').is_visible() and not p.locator('#modal[data-open=true]').is_visible()
        select(p,'stage')
        # Synthetic authorized lyrics, including intentionally long unbroken words and many lines.
        p.evaluate("""()=>{LYRICS.set(trackKey(S.current),{state:'done',source:'custom',synced:true,lines:Array.from({length:25},(_,i)=>({at:i*.5,text:i%3===0?'Проверка длинной строки без переноса '+'тест'.repeat(24):'Свет в тихой комнате, строка '+i}))});lyricRevision++;S.ly.size=74;applyLyVars();}""")
        for w,h in ((800,500),(1024,768),(1366,800),(1920,1080)):
            p.set_viewport_size({'width':round(w/zoom),'height':round(h/zoom)})
            for pane in ('stage','queue','lyrics','stage'):
                select(p,pane);p.wait_for_timeout(120);geometry(p,pane)
            select(p,'queue');p.wait_for_timeout(100)
            if p.locator('#fpx-divider').is_visible():
                verify_divider(p);geometry(p,'queue')
                select(p,'lyrics');p.wait_for_timeout(100);geometry(p,'lyrics')
            if out and zoom==1:p.screenshot(path=str(out/f'{w}-{h}-lyrics.png'))
            print(f'{w}x{h}@{zoom:.2f} exclusive tabs, geometry, divider PASS',flush=True)
        p.set_viewport_size({'width':1366,'height':800});select(p,'queue');p.wait_for_timeout(150)
        width=verify_divider(p)
        p.wait_for_function("JSON.parse(localStorage.meowave).x.fpSplitRatio>0")
        p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.locator('#expand').click();p.wait_for_selector('#fp[data-open=true]')
        p.wait_for_function("document.querySelector('[data-focus-fp=queue]').getAttribute('aria-pressed')==='true'")
        assert abs(float(p.locator('#fpx-divider').get_attribute('aria-valuenow'))-width)<2
        select(p,'stage');assert not p.locator('#fpx-divider').is_visible()
        assert p.evaluate("S.fpBgMode==='dynamic'") and not errors,errors
        print(f'zoom {zoom:.2f} reload saved selected pane and preferred divider width PASS',flush=True)
        ctx.close()
    b.close()
