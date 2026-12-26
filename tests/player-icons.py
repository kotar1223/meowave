"""Original Meowave 02 player symbols through built UI.
No external assets/accounts; local generated silence only.
Usage: python tests/player-icons.py DIST CHROMIUM
"""
import io,mimetypes,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='player-icons.test'
def serve(r):
    u=urlparse(r.request.url)
    if u.hostname!=host:return r.abort()
    f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or root not in f.parents:return r.fulfill(status=404,body='')
    return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def silence():
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
        w.setparams((1,2,8000,0,'NONE','not compressed'));w.writeframes(bytes(8000*2*45))
    return b.getvalue()
def glyph(p,sel,name,visible=True):
    button=p.locator(sel);svg=button.locator('.mw-player-icon')
    assert svg.count()==1 and svg.get_attribute('data-player-icon')==name,(sel,name)
    assert svg.get_attribute('aria-hidden')=='true' and svg.get_attribute('focusable')=='false'
    assert svg.locator('use').get_attribute('href')=='#mw-player-'+name
    assert button.get_attribute('aria-label'),sel
    assert not button.locator('.material-symbols-rounded').count()
    if visible:
        a=button.bounding_box();b=svg.bounding_box()
        assert a and b and a['x']<=b['x']+.5 and a['y']<=b['y']+.5 and a['x']+a['width']>=b['x']+b['width']-.5 and a['y']+a['height']>=b['y']+b['height']-.5,(sel,a,b)
        assert svg.locator('use').evaluate('e=>{const b=e.getBBox();return b.width>2&&b.height>2}'),sel
def select_play(p,playing,sel):
    glyph(p,sel,'pause' if playing else 'play')
    button=p.locator(sel);button.focus();p.evaluate("(sel)=>window.savedGlyph=document.querySelector(sel+' .mw-player-icon')",sel)
    p.keyboard.press('Enter')
    p.wait_for_function("playing=>S.playing===playing",arg=not playing)
    p.wait_for_function("args=>document.querySelector(args[0]+' .mw-player-icon')?.dataset.playerIcon===args[1]",arg=[sel,'play' if playing else 'pause'])
    assert button.evaluate("e=>document.activeElement===e&&e.querySelector('.mw-player-icon')===savedGlyph")
    glyph(p,sel,'play' if playing else 'pause')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for w,h,mobile in ((800,500,False),(1366,800,False),(390,844,True)):
        c=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,service_workers='block',reduced_motion='reduce')
        c.route('**/*',serve);c.route_web_socket('**/*',lambda ws:ws.close())
        p=c.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("if(!localStorage.meowave)localStorage.meowave=JSON.stringify({ob:true,lite:true,vol:.8,shuffle:false,repeat:false,x:{idle:false}})")
        p.goto('https://'+host+'/?mobile='+str(int(mobile)))
        p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.wait_for_selector('#app.ready')
        for sel,name in (('#play','play'),('#prev','previous'),('#next','next'),('#repeat','repeat'),('#shuffle','shuffle'),('#mute','volume')):
            glyph(p,sel,name,visible=p.locator(sel).is_visible())
        p.locator('#rail [data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files([{'name':'QA - '+n+'.wav','mimeType':'audio/wav','buffer':silence()} for n in ('First','Second')])
        p.wait_for_function("TRACKS.filter(t=>t.s==='local').length===2")
        p.locator('#libbody .row').filter(has_text='First').locator('.meta b').click()
        p.wait_for_function("S.playing && A.audio.duration>40")
        select_play(p,True,'#play')
        select_play(p,False,'#play')
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]')
        for act,name in (('prev','previous'),('next','next'),('repeat','repeat'),('shuffle','shuffle'),('play','pause')):
            glyph(p,'#fpc [data-act='+act+']',name)
        select_play(p,True,'#fpc .fpx-play')
        select_play(p,False,'#fpc .fpx-play')
        for act in ('shuffle','repeat'):
            ctl=p.locator('#fpc [data-act='+act+']');orig=ctl.get_attribute('aria-pressed')
            ctl.focus();p.keyboard.press('Enter')
            expect='false' if orig=='true' else 'true'
            assert ctl.get_attribute('aria-pressed')==expect and p.locator('#'+act).get_attribute('aria-pressed')==expect
            ctl.focus();p.keyboard.press('Enter');assert ctl.get_attribute('aria-pressed')==orig
        glyph(p,'#fpx-mute','volume',p.locator('#fpx-mute').is_visible())
        if p.locator('#fpx-mute').is_visible():
            p.locator('#fpx-mute').focus();p.keyboard.press('Enter')
            assert p.locator('#fpx-mute').get_attribute('aria-pressed')=='true'
            glyph(p,'#fpx-mute','muted');glyph(p,'#mute','muted',False)
            p.locator('#fpx-mute').focus();p.keyboard.press('Enter')
            assert p.locator('#fpx-mute').get_attribute('aria-pressed')=='false'
        # Actual range where available; mobile portrait may hide the volume
        # row entirely, so only verify its projected setting in that layout.
        if p.locator('#fpx-vol').is_visible():
            p.locator('#fpx-vol').fill('25')
            p.wait_for_function("Math.abs(S.vol-.25)<.02")
            glyph(p,'#fpx-mute','volume-low')
        else:
            p.evaluate('setVolume(.25)');glyph(p,'#fpx-mute','volume-low',False)
        p.evaluate('setVolume(.8)')
        assert p.locator('#fptrack .f').evaluate('e=>getComputedStyle(e).height')=='3px'
        assert p.locator('.m3w').count()==0
        # Previous/next are genuine transport: choose the other imported file.
        old=p.evaluate('S.current.id')
        p.locator('#fpc [data-act=next]').click()
        p.wait_for_function("old=>S.current.id!==old",arg=old)
        p.locator('#fpclose').click()
        if not mobile:
            # Browser mini-window: the genuine Ctrl+M entry point, not
            # fabricated extra controls. Pausing in mini updates the same
            # current transport state and SVG.
            p.keyboard.press('Control+m');p.wait_for_selector('#mini[data-open=true]')
            for act,name in (('prev','previous'),('next','next'),('play','pause' if p.evaluate('S.playing') else 'play')):
                glyph(p,'#mini [data-mini='+act+']',name)
            select_play(p,p.evaluate('S.playing'),'#mini [data-mini=play]')
            p.locator('#mini [data-mini=exit]').click()
            p.wait_for_selector('#mini',state='hidden')
        assert not errors,errors
        print(f'{w}x{h}: original SVG render, keyboard Play/Pause identity/label, toggle mirroring, volume, straight seek, real track change'+(' and mini controls' if not mobile else '')+' PASS',flush=True)
        c.close()
    browser.close()
