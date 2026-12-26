"""Straight seek on actual playback surfaces; old Wave preference is removed.
Synthetic silence only. Usage: python tests/fp-straight-seek.py DIST CHROMIUM."""
import io,mimetypes,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='seek-straight.test'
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
def drag(p,sel,start,end):
    bar=p.locator(sel);box=bar.bounding_box();x,y=box['x'],box['y']+box['height']/2
    p.mouse.move(x+box['width']*start,y);p.mouse.down()
    p.mouse.move(x+box['width']*end,y,steps=6)
    p.wait_for_function("(args)=>Math.abs(parseFloat(document.querySelector(args[0]).dataset.seekProgress)-args[1]*100)<4",arg=[sel,end])
    p.mouse.up()
    p.wait_for_function("ratio=>Math.abs(A.audio.currentTime/A.audio.duration-ratio)<.05",arg=end)
    assert p.locator(sel+' .f').evaluate("e=>Math.abs(e.getBoundingClientRect().width/e.parentElement.clientWidth-"+str(end)+")<.05")
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for mobile in (False,True):
        c=b.new_context(viewport={'width':390,'height':844} if mobile else {'width':1366,'height':800},has_touch=mobile,is_mobile=mobile,service_workers='block',reduced_motion='reduce')
        c.route('**/*',serve);p=c.new_page();errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
        p.add_init_script("if(!localStorage.meowave)localStorage.meowave=JSON.stringify({ob:true,lite:true,x:{idle:false,cz:{a:{seekStyle:'wave'},d:{},l:{}}}});")
        p.goto('https://'+host+'/?mobile='+str(int(mobile)));p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        assert p.evaluate("!MWCZ.get().a.seekStyle && !document.querySelector('.m3w') && !!document.querySelector('#hero .mw-pulse-art')")
        p.locator('#rail [data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files({'name':'QA - Seek silence.wav','mimeType':'audio/wav','buffer':silence()})
        p.wait_for_function("TRACKS.some(t=>t.s==='local')")
        p.locator('#libbody .row').filter(has_text='Seek silence').locator('.meta b').click()
        p.wait_for_function("S.playing && A.audio.duration>40")
        drag(p,'#btrack',.1,.35)
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]')
        assert p.locator('#fptrack .f').evaluate("e=>getComputedStyle(e).height")=='3px'
        drag(p,'#fptrack',.4,.65)
        p.locator('.fpx-play').click();p.wait_for_function("!S.playing")
        drag(p,'#fptrack',.6,.2)
        assert not p.locator('.m3w,.m3-wave-svg').count()
        p.evaluate("MWCZ.set({a:{seekStyle:'classic'},d:{},l:{}})")
        assert p.locator('#fptrack .f').evaluate("e=>getComputedStyle(e).height")=='4px'
        p.evaluate("MWCZ.set({a:{seekStyle:'wave'},d:{},l:{}})")
        assert p.locator('#fptrack .f').evaluate("e=>getComputedStyle(e).height")=='3px'
        assert not errs,errs
        print(('mobile' if mobile else 'desktop')+': no animated wave node, old theme migration, 3px/4px straight fill, real pointer seek playing and paused PASS',flush=True)
        c.close()
    b.close()
