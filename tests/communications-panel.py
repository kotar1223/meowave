"""Offline compact communications acceptance: test existing messenger and real
browser local playback only with synthetic users, original silent WAV, no writes.
Usage: python tests/communications-panel.py dist /path/to/chromium"""
import ast,io,mimetypes,os,sys,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path(sys.argv[1]).resolve();host='comms-panel.test'
mock_file=Path(__file__).with_name('messenger-focus-smoke.py')
tree=ast.parse(mock_file.read_text());MOCK=next(ast.literal_eval(n.value) for n in tree.body if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='MOCK')
def serve(route):
    url=urlparse(route.request.url)
    if url.hostname!=host:return route.abort()
    f=(base/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or base not in f.parents:return route.fulfill(status=404,body='')
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def snap(p,label):
    d=os.environ.get('MW_COMM_SCREENSHOTS')
    if d:
        Path(d).mkdir(exist_ok=True,parents=True)
        p.locator('#toasts .toast').first.wait_for(state='hidden',timeout=8000)
        p.screenshot(path=str(Path(d)/(label+'.png')))
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for width,height,mobile in [(1366,800,False),(390,844,True),(320,640,True)]:
        pg=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
        pg.set_default_timeout(6000);pg.route('**/*',serve);errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
        pg.goto('https://'+host+'/?mobile='+str(int(mobile)))
        pg.wait_for_function('window.MWCommunications && document.documentElement.dataset.focusReady==="true"')
        for _ in range(5):pg.locator('#obnext').click()
        pg.locator('#nav-more-btn').click();pg.locator('#focus-more-people').click()
        pg.wait_for_selector('#v-people[data-comm-panel=true] .comm-guest')
        assert pg.locator('#peoplebody').is_hidden(), "do not present local mock friends as real guest contacts"
        pg.keyboard.press('Escape')
        pg.wait_for_function('!document.documentElement.dataset.focusComms&&document.activeElement?.id==="focus-more-people"')
        pg.locator('[data-nav=library]').click()
        buf=io.BytesIO()
        with wave.open(buf,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(b'\0'*8000*2*90)
        pg.locator('#libtabs [data-tab=loc]').click()
        with pg.expect_file_chooser() as picker:pg.locator('#pulse-add-files').click()
        picker.value.set_files({'name':'Демо - Тестовый сигнал.wav','mimeType':'audio/wav','buffer':buf.getvalue()})
        pg.locator('#libbody .row .meta b').first.click();pg.wait_for_function('S.playing && S.current.s==="local"')
        # Original app contacts/message transport is replaced by the existing
        # test fixture. It has no network access and no actual recipients.
        pg.evaluate(MOCK.replace('Ada Fixture','Мира · демо').replace('Bea Fixture','Лев · демо').replace('synthetic unread','Включаем волну вместе?').replace('synthetic read','Я здесь'));pg.evaluate("window.dispatchEvent(new Event('mw:focus-account'))")
        pg.locator('[data-nav=home]').click()
        if mobile:
            pg.locator('#nav-more-btn').click();pg.locator('#focus-more-chats').click();trigger='focus-more-chats';under='more'
        else:
            pg.locator('#focus-comm-open').click();trigger='focus-comm-open';under='home'
        pg.wait_for_selector('#v-chats[data-comm-panel=true] #msgr-list [data-peer]')
        assert pg.locator('#msgr').count()==1
        assert pg.locator('#v-'+under).evaluate('n=>n.inert&&n.dataset.commUnder==="true"')
        panel=pg.locator('.view[data-comm-panel=true]');rect=panel.bounding_box()
        assert rect and rect['width']<=width and rect['x']>=-1 and rect['y']>=-1,rect
        if not mobile:
            # Now Playing is a persistent dock in the desktop shell. The chat
            # stays compact and right-aligned in the remaining music viewport;
            # it must not overlap the separate playback sidebar.
            viewbox=pg.locator('#app>.main>.views').bounding_box()
            asidebox=pg.locator('#focus-desktop-aside').bounding_box()
            assert rect['width']<=340.5 and abs(rect['x']+rect['width']-(viewbox['x']+viewbox['width']))<=12,rect
            assert rect['x']+rect['width']<=asidebox['x']+1,(rect,asidebox)
        assert pg.evaluate('document.documentElement.scrollWidth===innerWidth')
        assert pg.locator('.comm-tabs button').count()==4
        pg.locator('#msgr-set').click();pg.wait_for_selector('.cs-dlg[role=dialog]')
        if mobile:
            # The actual native recording showed the privacy switch cut off
            # near the sticky Close footer. At bottom of the real body it must
            # be fully visible, reachable and not covered by the footer.
            dialog=pg.locator('.cs-dlg');body=dialog.locator('.mdd-b');footer=dialog.locator('.mdd-a')
            switch=dialog.locator('[data-preview]');close=footer.locator('button').first
            body.evaluate('e=>e.scrollTop=e.scrollHeight');switch.scroll_into_view_if_needed()
            a=switch.bounding_box();b=body.bounding_box();f=footer.bounding_box();c=close.bounding_box()
            assert all((a,b,f,c)),(a,b,f,c)
            assert a['width']>=43.5 and a['height']>=43.5 and c['height']>=43.5,(a,c)
            assert a['y']>=b['y']-1 and a['y']+a['height']<=min(b['y']+b['height'],f['y'])+1,(a,b,f)
            assert c['y']>=0 and c['y']+c['height']<=height+1,c
            assert switch.evaluate('e=>{let b=e.getBoundingClientRect();return e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}'),'privacy switch covered by footer'
            original=switch.get_attribute('aria-checked');switch.click();assert switch.get_attribute('aria-checked')!=original
            switch.click();assert switch.get_attribute('aria-checked')==original
            close.click()
            print('mobile privacy switch and footer reachable after actual scroll',width,flush=True)
        else:pg.keyboard.press('Escape')
        pg.wait_for_selector('.cs-dlg[role=dialog]',state='hidden')
        assert pg.locator('#v-chats[data-comm-panel=true]').is_visible()
        pg.locator('#play').click();pg.wait_for_function('!S.playing')
        pg.locator('#play').click();pg.wait_for_function('S.playing && S.current.s==="local"')
        pg.locator('#msgr-list [data-peer]').first.click()
        text=pg.locator('#msgr-main .minp');text.fill('Включаем, я здесь');snap(pg,str(width)+'-chat')
        assert pg.locator('#msgr .msgr-side').is_hidden()
        assert pg.locator('#comm-close').is_visible()
        assert pg.evaluate('S.playing&&S.current.s==="local"')
        pg.evaluate("fixture.messages.push(fixture.row(fixture.sequence++,fixture.B,'sensitive fixture only',false))")
        pg.evaluate("renderMessenger()");pg.wait_for_function('fixture.notifications.length>0')
        caption=pg.evaluate('fixture.notifications.at(-1).slice(0,2)')
        assert caption[0]=='Meowave' and 'sensitive' not in caption[1],caption
        # First Escape backs out of the conversation, preserving its draft.
        pg.keyboard.press('Escape')
        pg.wait_for_selector('#v-chats[data-comm-panel=true] #msgr-list')
        pg.locator('#msgr-list [data-peer]').first.click();assert text.input_value()=='Включаем, я здесь'
        pg.locator('#comm-close').click()
        pg.wait_for_function('x=>document.activeElement?.id===x',arg=trigger)
        assert pg.locator('#v-'+under).evaluate('n=>!n.inert')
        # Follow the existing notification's actual click while the panel is closed.
        pg.evaluate('fixture.notifications.at(-1)[2].onClick()')
        pg.wait_for_selector('#v-chats[data-comm-panel=true] #msgr-main .minp')
        pg.locator('[data-comm-tab=chats]').focus();pg.keyboard.press('ArrowRight')
        pg.wait_for_selector('#v-people[data-comm-panel=true]');pg.locator('[data-comm-tab=requests]').click()
        pg.wait_for_function('PEOPLE_FILTER==="requests" && document.querySelector("#fr-content")?.textContent.trim().length>0')
        pg.locator('[data-comm-tab=rooms]').click()
        # Generated room fixture exercises the exact production room layout.
        # No one joins/leaves a real room; transport is not invoked.
        pg.evaluate("""() => {const room={id:'local-fixture',name:'Ночной эфир · демо',join_code:'DEMO',is_private:false,playing:false,
            host_id:fixture.A,track:{id:'local-fixture-track',s:'local',a:'Демо',t:'Тестовый сигнал',d:90}};
          SOC.room=room;SOC.roomRole='listener';SOC.roomMembers=[
            {user_id:fixture.A,role:'owner',username:'Мира · демо',profile:{username:'Мира · демо'}},
            {user_id:fixture.B,role:'listener',username:'Лев · демо',profile:{username:'Лев · демо'}}];
          document.getElementById('roombody').innerHTML=rmRoomHtml(room);
          paintRoomMembers();paintRoomNow();
          document.getElementById('roomql').innerHTML=rmRow({t:'Тестовый сигнал',a:'Демо'},0,'');
          document.getElementById('roomchat').textContent='Демонстрационная комната';}""")
        pg.locator('[data-comm-room=chat]').click();assert pg.locator('.roomchatcol').is_visible() and pg.locator('#rmx-mem').is_hidden()
        pg.locator('[data-comm-room=members]').click();assert pg.locator('#rmx-mem').is_visible() and pg.locator('.roomchatcol').is_hidden()
        snap(pg,str(width)+'-room');pg.keyboard.press('Escape')
        pg.wait_for_function('!document.documentElement.dataset.focusComms')
        assert pg.evaluate('fixture.writes.length===0 && S.playing && S.current.s==="local"')
        assert not errors,errors;print(width,'singleton, tabs, no guest data, draft/escape, return focus, room sections, local playback/no writes: PASS')
        pg.close()
    browser.close()
