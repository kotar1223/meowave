"""Offline-only personal queue ordering. Tests actual full player entry points.
python tests/queue-order-smoke.py DIST CHROMIUM [SCREENSHOT_DIR]
"""
import io,mimetypes,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='queue-order.test'
shots=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots:shots.mkdir(parents=True,exist_ok=True)
def route(r):
    parsed=urlparse(r.request.url)
    if parsed.hostname!=host:return r.abort()
    f=(root/(parsed.path.lstrip('/') or 'index.html')).resolve()
    if root not in f.parents or not f.is_file():return r.fulfill(status=404,body='')
    return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def silence():
    b=io.BytesIO()
    with wave.open(b,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(bytes(8000*2*45))
    return b.getvalue()
files=[{'name':'Studio - Queue '+title+'.wav','mimeType':'audio/wav','buffer':silence()} for title in ['Alpha','Beta','Gamma','Delta','Epsilon']]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for width,height,mobile,lang in [(320,640,True,'ru'),(390,844,True,'en'),(1366,800,False,'ru'),(800,500,False,'en')]:
        ctx=browser.new_context(viewport={'width':width,'height':height},locale=lang,reduced_motion='reduce',service_workers='block',has_touch=mobile)
        ctx.route('**/*',route);ctx.route_web_socket('**/*',lambda ws:ws.close())
        p=ctx.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script(f"if(!localStorage.meowave)localStorage.meowave=JSON.stringify({{ob:true,lang:'{lang}',x:{{idle:false}},lite:true}});")
        p.goto('https://'+host+'/?mobile='+str(int(mobile)))
        p.wait_for_selector('html[data-focus-ready=true]',state='attached')
        p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
        with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
        picker.value.set_files(files)
        p.wait_for_function("TRACKS.filter(x=>x.s==='local').length===5")
        p.locator('#libbody .row .meta b').first.click()
        p.wait_for_function("S.current?.s==='local'&&S.playing&&queue.length===4")
        order=lambda:p.evaluate("queue.map(x=>String(x.id))")
        original=order()
        current=p.evaluate("String(S.current.id)")
        key=p.evaluate("PLAYCTX.key")
        p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]')
        tab='#mfp-tabs [data-pane=queue]' if mobile else '.focus-fp-tabs [data-focus-fp=queue]'
        p.locator(tab).click();p.wait_for_selector('#fpq',state='visible')
        assert p.locator('#fpq button[data-qmove]').count()==0
        toggle=p.locator('#qorder')
        toggle.click();assert toggle.get_attribute('aria-pressed')=='true';assert order()==original
        row=lambda i:p.locator(f'#fpq .fpq-row[data-qidx="{i}"]')
        button=lambda i,d:row(i).locator(f'button[data-qmove="{d}"]')
        # In edit mode, a row title is not a jump-ahead / playback command.
        row(1).locator('.fpq-tx b').click()
        assert p.evaluate("String(S.current.id)")==current and order()==original
        target=original[2]
        button(2,-1).focus();p.keyboard.press('Space')
        expected=original.copy();expected[1],expected[2]=expected[2],expected[1]
        assert order()==expected
        assert button(1,-1).evaluate("(b)=>document.activeElement===b")
        assert p.locator('#fpq-order-status').text_content()
        # Move to front, disabled boundary still retains the same action focus.
        button(1,-1).click()
        expected[0],expected[1]=expected[1],expected[0]
        assert order()==expected and order()[0]==target
        assert button(0,-1).get_attribute('aria-disabled')=='true'
        assert button(0,-1).evaluate("(b)=>document.activeElement===b")
        p.keyboard.press('Enter');assert order()==expected
        assert p.evaluate("String(S.current.id)")==current and p.evaluate("PLAYCTX.key")==key and p.evaluate("S.playing")
        # A controlled no-op render must not remount focused controls.
        assert p.evaluate("()=>{const old=document.activeElement;renderFPBody();return old===document.activeElement}")
        # A stale snapshot can't move the wrong track when the queue has advanced
        # or changed between renders. Simulate an existing schedule update.
        p.evaluate("()=>{const first=queue.shift();queue.push(first)}")
        stale=order()
        button(1,-1).click();assert order()==stale
        expected=stale
        # The editor hides whenever server room / Wave owns the schedule.
        assert p.evaluate("()=>{SOC.room={id:'fixture-room'};renderFPBody();const hidden=!document.querySelector('#qorder');SOC.room=null;renderFPBody();return hidden}")
        assert p.evaluate("()=>{const old=PLAYCTX;PLAYCTX={key:'wave'};renderFPBody();const hidden=!document.querySelector('#qorder');PLAYCTX=old;renderFPBody();return hidden}")
        assert toggle.get_attribute('aria-pressed')=='false'
        assert p.locator('#fpq .fpq-row .fpq-art').first.is_visible()
        toggle.click();assert toggle.get_attribute('aria-pressed')=='true'
        # Down on a visible row updates only its adjacent queue occurrence.
        button(0,1).click()
        expected[0],expected[1]=expected[1],expected[0]
        assert order()==expected
        assert p.evaluate("Array.from(document.querySelectorAll('#fpq .fpq-row'),x=>x.dataset.track).join('|')===queue.map(x=>String(x.id)).join('|')")
        if mobile:
            assert p.locator('#fpq .fpq-now .fpq-art').is_visible()
            if width<=360:assert p.locator('#fpq .fpq-row .fpq-art').first.is_hidden()
            else:assert p.locator('#fpq .fpq-row .fpq-art').first.is_visible()
            b=button(0,1).bounding_box();assert b and b['width']>=43.5 and b['height']>=43.5,b
        q=p.locator('#fpq');assert q.evaluate("x=>x.scrollWidth<=x.clientWidth+1")
        for el in p.locator('#fpq button[data-qmove]:visible').all():
            b=el.bounding_box();assert b and -1<=b['x'] and b['x']+b['width']<=width+1,b
        if shots:
            p.wait_for_timeout(4500);p.screenshot(path=str(shots/f'queue-order-{width}-{lang}.png'))
        toggle.click();assert p.locator('#fpq button[data-qmove]').count()==0
        assert order()==expected
        # Actual Next consumes the newly first item. The transport remains the
        # app's existing entry point and plays only synthetic local files.
        p.locator('#fpclose').click();p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
        p.locator('#next').click()
        p.wait_for_function("(id)=>String(S.current.id)===id",arg=expected[0])
        assert order()==expected[1:] and p.evaluate("S.current.s==='local'")
        assert not errors,errors
        print(width,lang,'isolated personal queue reorder / keyboard focus / stale snapshot / room+wave guards / real next PASS',flush=True)
        ctx.close()
    browser.close()
