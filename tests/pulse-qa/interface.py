"""Independent UI acceptance test for Meowave Pulse. All requests are intercepted.
Usage: python interface.py DIST CHROMIUM SCREENSHOTS
The fixtures are original digital silence, not music recordings. No services,
accounts, stored library contents or private user data are accessed.
"""
import io,mimetypes,sys,wave,traceback,re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]; OUT=Path(sys.argv[3])
OUT.mkdir(parents=True,exist_ok=True)
UA='Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'
TITLES=['После тишины','Окна в сумерках','Медленный свет','Тёплый шум','Дальний берег','Очень длинное название тестового локального трека с несколькими словами']
def silence(seconds):
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
        w.setparams((1,2,8000,0,'NONE','not compressed')); w.writeframes(bytes(8000*2*seconds))
    return b.getvalue()
FILES=[{'name':'Meowave Studio - '+t+'.wav','mimeType':'audio/wav','buffer':silence(25+i)} for i,t in enumerate(TITLES)]
def route(r):
    u=urlparse(r.request.url)
    if u.hostname!='meowave.test': return r.abort()
    dest=(ROOT/(u.path.lstrip('/') or 'index.html')).resolve()
    if not dest.is_file() or not dest.is_relative_to(ROOT): return r.fulfill(status=404,body='')
    return r.fulfill(path=dest,content_type=mimetypes.guess_type(dest)[0] or 'application/octet-stream')
def boot(browser,w,h,mobile=True,reduced='reduce',large=False):
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=1,
              reduced_motion=reduced,service_workers='block',locale='ru-RU',timezone_id='UTC')
    if mobile: opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts)
    ctx.route('**/*',route)
    p=ctx.new_page(); p.set_default_timeout(6500)
    errs=[]; p.on('pageerror',lambda e: errs.append(str(e)))
    p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'))
    p.wait_for_function('window.MW_LEGACY_READY')
    for s in range(5):
        p.wait_for_function("(i)=>document.querySelector('#ob').dataset.step===String(i)",arg=s)
        p.locator('#obnext').click()
    p.wait_for_function("document.querySelector('#ob').hidden")
    assert p.evaluate("document.documentElement.dataset.mobile==='android'") == mobile
    if large: p.evaluate("document.documentElement.style.fontSize='125%'")
    return ctx,p,errs
def check_rect(p,sel,w=44,h=44,visible=True,unclipped=True):
    node=p.locator(sel).first
    if visible: node.wait_for(state='visible')
    b=node.bounding_box()
    v=p.viewport_size
    assert b and b['width']>=w-.5 and b['height']>=h-.5,(sel,b)
    if unclipped:
        assert b['x']>=-1 and b['y']>=-1 and b['x']+b['width']<=v['width']+1 and b['y']+b['height']<=v['height']+1,(sel,b,v)
    return node
def hfit(p,sel):
    elements=p.locator(sel).evaluate_all("""es=>es.filter(e=>e.getClientRects().length>0).map(e=>{
      const r=e.getBoundingClientRect();
      return {text:e.textContent.trim().slice(0,55),l:r.left,r:r.right,sw:e.scrollWidth,cw:e.clientWidth};
    })""")
    width=p.viewport_size['width']; assert elements,sel
    assert all(x['l']>=-1 and x['r']<=width+1 for x in elements), (sel,elements)
def overflow(p):
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), 'root horizontal overflow'
def snap(p,label):
    p.screenshot(path=str(OUT/(label+'.png')),animations='disabled')
def visible(p,sel):
    return p.locator(sel).count()>0 and p.locator(sel).first.is_visible()
def more(p,view):
    if p.locator('#v-more').count():
        if p.locator('#v-more').get_attribute('data-active')!='true':
            p.locator('#nav-more-btn').click()
            p.wait_for_function("document.querySelector('#v-more')?.dataset.active==='true'")
        target=p.locator('#v-more [data-nav='+view+'],#focus-more-'+view+',#v-more [data-more-nav='+view+']').first
        target.click()
    else:
        target=p.locator('[data-nav='+view+']')
        if p.locator('#nav-more-btn').is_visible() and p.locator('.rail').get_attribute('data-stage')!='extra':
            p.locator('#nav-more-btn').click()
        target.click()
def wave_appearance_open(p,mobile=False,keyboard=False):
    # R5 has one visible Regulation entry, then the nested appearance dialog.
    parent=p.locator('#wv-tune')
    if not visible(p,'#wave-look-open'):
        parent.wait_for(state='visible');b=parent.bounding_box()
        assert b and b['height']>=40 and b['width']>=40,b
        if keyboard:parent.focus();p.keyboard.press('Enter')
        elif mobile:parent.tap()
        else:parent.click()
        p.locator('#wvs[data-open=true]').wait_for(state='visible')
    tr=p.locator('#wave-look-open');tr.scroll_into_view_if_needed();tr.wait_for(state='visible')
    b=tr.bounding_box()
    if mobile:assert b and b['height']>=43.5 and b['width']>=43.5,b
    assert tr.get_attribute('aria-label') or tr.get_attribute('title') or tr.text_content().strip()
    if keyboard:tr.focus();p.keyboard.press('Enter')
    elif mobile:tr.tap()
    else:tr.click()
    p.locator('#pulse-wave-settings').wait_for(state='visible')
    assert tr.get_attribute('aria-expanded')=='true'
    return tr
def wave_appearance_close(p,keyboard=True):
    tr=p.locator('#wave-look-open')
    if keyboard:p.keyboard.press('Escape')
    else:p.locator('.pulse-look-done').click()
    p.locator('#pulse-wave-settings').wait_for(state='hidden')
    assert tr.get_attribute('aria-expanded')=='false'
    assert p.locator('#wvs').get_attribute('data-open')=='true'
    if keyboard:assert tr.evaluate('e=>document.activeElement===e'),'nested appearance lost return focus'
    if keyboard:p.keyboard.press('Escape')
    else:p.locator('#wvs-x').click()
    p.locator('#wvs').wait_for(state='hidden')
    assert p.locator('#wv-tune').get_attribute('aria-expanded')=='false'
    if keyboard:assert p.locator('#wv-tune').evaluate('e=>document.activeElement===e'),'Regulation lost return focus'

def home_top(p):
    if p.locator('.pulse-home-scroll').count():p.locator('.pulse-home-scroll').evaluate('e=>e.scrollTop=0')
def name(p,node):
    return node.get_attribute('aria-label') or node.get_attribute('title') or node.text_content().strip()
def ratio(p,selector):
    # Approximation of computed text/solid layered backdrop. Gradients or art
    # require the separate screenshot inspection; don't claim WCAG certification.
    return p.locator(selector).first.evaluate("""node=>{
      const c=document.createElement('canvas');c.width=c.height=1;
      const x=c.getContext('2d',{willReadFrequently:true});
      const rgb=s=>{x.clearRect(0,0,1,1);x.fillStyle='rgba(0,0,0,0)';x.fillStyle=s;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data]};
      const composite=(a,b)=>{let r=a[3]/255;return [a[0]*r+b[0]*(1-r),a[1]*r+b[1]*(1-r),a[2]*r+b[2]*(1-r),255]};
      const cs=getComputedStyle(node);let a=node,list=[],images=[];
      while(a){const s=getComputedStyle(a);list.push(rgb(s.backgroundColor));if(s.backgroundImage!=='none') images.push(s.backgroundImage.slice(0,60));a=a.parentElement}
      let bg=list.reverse().reduce((b,a)=>composite(a,b),[255,255,255,255]);
      const fg=composite(rgb(cs.color),bg);
      const lum=v=>{let ar=v.slice(0,3).map(v=>{v=v/255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)});return ar[0]*.2126+ar[1]*.7152+ar[2]*.0722};
      return {ratio:(Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05),fg,bg,images};
    }""")
def swipe(p,x1,y1,x2,y2):
    session=p.context.new_cdp_session(p)
    session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x1,'y':y1}]})
    for i in range(1,9):
        x=x1+(x2-x1)*i/8;y=y1+(y2-y1)*i/8
        session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y}]});p.wait_for_timeout(16)
    session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});session.detach()
def import_files(p,mobile):
    p.locator('[data-nav=library]').click()
    # Files is no longer the default or dominant Media tab. Explicitly open
    # the real Files tab for this import regression; do not mock visibility.
    if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected')!='true':
        p.locator('#libtabs [data-tab=loc]').click()
    button=check_rect(p,'#pulse-add-files',44,40)
    with p.expect_file_chooser() as picker:
        button.focus();p.keyboard.press('Enter')
    picker.value.set_files(FILES)
    if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected') != 'true': p.locator('#libtabs [data-tab=loc]').click()
    p.wait_for_function("document.querySelectorAll('#libbody .row').length === "+str(len(TITLES)))
    overflow(p)
def open_player(p,mobile):
    if mobile and visible(p,'#np-open'):
        assert not visible(p,'#expand'),'duplicate tiny mobile fullscreen control'
        check_rect(p,'#np-open',44,44)
        art=p.locator('#np-open .art').first
        if visible(p,'#np-open .art'):art.tap()
        else:p.locator('#np-open').tap()
    elif visible(p,'#expand'):
        p.locator('#expand').click()
    elif visible(p,'.mw-current-cover'):
        p.locator('.mw-current-cover').click()
    elif mobile:
        b=p.locator('.bar').bounding_box();swipe(p,b['x']+b['width']*.30,b['y']+b['height']*.28,b['x']+b['width']*.30,b['y']-70)
    else: raise AssertionError('no visible expand player affordance')
    p.wait_for_function("document.querySelector('#fp').dataset.open==='true'")
def test_top(p,mobile,label):
    more(p,'top')
    p.wait_for_function("document.querySelector('#topbody .top-podium')!==null")
    # Only inject non-networked fake render inputs. Never sign in or query server.
    p.evaluate("""async ()=>{
      const old=sb;
      const rows=Array.from({length:5},(_,i)=>({user_id:'qa-user-'+i,seconds:86400*(10-i),
       username:'Очень длинное имя пользователя для проверки ширины '+i,
       avatar_url:null,privacy:{},equipped_badge:null,equipped_badges:[]}));
      sb={rpc:async()=>({data:rows,error:null}),from:()=>({select:()=>({in:async()=>({data:[],error:null})})})};
      try{await renderTop()}finally{sb=old}
    }""")
    assert p.locator('#topbody .podium-card').count()==3
    hfit(p,'#topbody .podium-card');hfit(p,'#topbody .top-list > *');overflow(p)
    snap(p,label+'-top')
def run(browser,w,h,mobile=True,large=False):
    label=('android' if mobile else 'desktop')+f'-{w}x{h}'+('-large' if large else '')
    ctx,p,errs=boot(browser,w,h,mobile,large=large)
    try:
        # Primary Wave affordances, no hidden-art interaction in empty state.
        assert visible(p,'.mw-pulse-art'),'Pulse artwork not visible'
        style=p.locator('.mw-pulse-card').evaluate("e=>{let s=getComputedStyle(e);return {border:parseFloat(s.borderTopWidth),image:s.backgroundImage,color:s.backgroundColor}}")
        assert style['border']==0 and style['image']=='none' and style['color'] in ('rgba(0, 0, 0, 0)','transparent'),('Wave should not be a drawn card',style)
        assert visible(p,'#hero-t') and visible(p,'#hero-s'),'missing Wave text'
        check_rect(p,'#start',44,40)
        for duplicate in ['#focus-sources','#focus-wave-tune','#pulse-wave-settings-button']:
            assert not visible(p,duplicate),('duplicate Wave setting',duplicate)
        check_rect(p,'#wv-tune',40,40)
        if mobile:
            for n in p.locator('.rail-group-main .navbtn').all():
                b=n.bounding_box();assert b and b['height']>=43.5 and b['width']>=43.5,b
        overflow(p);snap(p,label+'-empty-wave')
        for selector in ['#hero-t','#hero-s','#start']:
            c=ratio(p,selector);print('CONTRAST (computed solid colors)',label,selector,round(c['ratio'],2),flush=True)
        if visible(p,'#hs-toggle'):
            p.locator('#hs-toggle').click()
            assert p.locator('#hs-toggle').get_attribute('aria-expanded')=='true'
            p.locator('#hs-toggle').click()
            home_top(p)
        import_files(p,mobile)
        snap(p,label+'-media')
        # Focus search icon opens the actual search screen and entry.
        if visible(p,'#focus-top-search'):
            check_rect(p,'#focus-top-search',40,40).click()
        else:p.locator('[data-nav=search]').click()
        p.wait_for_function("document.querySelector('#v-search')?.dataset.active==='true'")
        q=p.locator('#q');q.wait_for(state='visible');q.fill(TITLES[0])
        p.wait_for_function("x=>document.querySelector('#sres')?.textContent.includes(x)",arg=TITLES[0])
        if visible(p,'#search-clear'):p.locator('#search-clear').click()
        else:q.fill('')
        p.locator('[data-nav=library]').click()
        if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected')!='true':p.locator('#libtabs [data-tab=loc]').click()
        for selector in ['#pulse-add-files','#libbody .row .meta b','#libbody .row .meta span']:
            if visible(p,selector):
                c=ratio(p,selector);print('CONTRAST (computed solid colors)',label,selector,round(c['ratio'],2),flush=True)
        if mobile:
            b=p.locator('#libtabs').bounding_box()
            scrollable=p.locator('#libtabs').evaluate("e=>e.scrollWidth>e.clientWidth+1")
            if scrollable:
                p.locator('#libtabs').evaluate("e=>e.scrollLeft=0")
                swipe(p,b['x']+b['width']*.85,b['y']+b['height']/2,b['x']+b['width']*.15,b['y']+b['height']/2)
                assert p.locator('#libtabs').evaluate("e=>e.scrollLeft>0"),'library tab bar did not scroll by touch'
            p.locator('#libtabs [data-tab=art]').click()
            assert p.locator('#libtabs [data-tab=art]').get_attribute('aria-selected')=='true'
            p.locator('#libtabs [data-tab=loc]').click()
            last=p.locator('#libbody .row').last.locator('.meta b')
            last.scroll_into_view_if_needed()
            assert last.evaluate("e=>{let b=e.getBoundingClientRect();return e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))}"),'last row hidden by overlay/mini player'
        rows=p.locator('#libbody .row')
        first=rows.filter(has_text=TITLES[0]);third=rows.filter(has_text=TITLES[2])
        first.locator('.meta b').click()
        p.wait_for_function("x=>S.current.t===x && A.audio.currentTime>.1 && !A.audio.paused",arg=TITLES[0])
        p.locator('#play').click();p.wait_for_function("!S.playing && A.audio.paused")
        p.locator('#play').click();p.wait_for_function("S.playing && !A.audio.paused")
        if mobile:
            menu=third.locator('.pulse-row-menu')
            menu.wait_for(state='visible')
            assert name(p,menu),'empty accessible menu name'
            b=menu.bounding_box();assert b['height']>=43.5 and b['width']>=43.5,b
            menu.tap()
        elif third.locator('.pulse-row-menu').count() and third.locator('.pulse-row-menu').is_visible():
            third.locator('.pulse-row-menu').click()
        else: third.locator('.meta b').click(button='right')
        p.locator('[data-ctx=qnext]').wait_for(state='visible')
        if mobile:assert menu.get_attribute('aria-expanded')=='true'
        assert p.evaluate("S.current.t")==TITLES[0], 'menu changed playback'
        snap(p,label+'-menu')
        p.locator('[data-ctx=qnext]').click()
        assert p.evaluate("queue[0].t")==TITLES[2]
        assert p.evaluate("S.current.t")==TITLES[0]
        if mobile:
            menu=third.locator('.pulse-row-menu')
            menu.focus();p.keyboard.press('Enter');p.locator('[data-ctx=qnext]').wait_for(state='visible')
            assert menu.get_attribute('aria-expanded')=='true'
            p.keyboard.press('Escape');p.locator('[data-ctx=qnext]').wait_for(state='hidden')
            assert menu.get_attribute('aria-expanded')=='false'
            assert menu.evaluate("e=>document.activeElement===e"),'closing menu lost keyboard focus'
        # Open current track from home; preserve real controls, not mock screens.
        p.locator('[data-nav=home]').click();home_top(p);overflow(p);snap(p,label+'-wave-playing')
        if not mobile and p.locator('#focus-root').count():
            p.locator('.focus-side-queue').wait_for(state='visible')
            assert TITLES[2] in p.locator('.focus-side-queue').inner_text(), 'React desktop queue missing actual Play next change'
            assert p.evaluate("S.current.t")==TITLES[0]
            like=p.locator('.focus-side-like')
            if like.is_visible():
                before=like.get_attribute('aria-pressed');like.click()
                p.wait_for_function("old=>document.querySelector('.focus-side-like')?.getAttribute('aria-pressed')!==old",arg=before)
            p.locator('.focus-side-open-queue').click()
            p.wait_for_function("document.querySelector('#fp').dataset.open==='true' && document.querySelector('#fpq')?.getClientRects().length>0")
            assert TITLES[2] in p.locator('#fpq').inner_text()
            p.evaluate("closeFP()")
            p.locator('.focus-side-expand').click()
            p.wait_for_function("document.querySelector('#fp').dataset.open==='true'")
        else:open_player(p,mobile)
        snap(p,label+'-player')
        p.locator('.fpx-play').click();p.wait_for_function("!S.playing && A.audio.paused")
        b=p.locator('#fptrack').bounding_box();p.mouse.click(b['x']+b['width']*.6,b['y']+b['height']*.5)
        p.wait_for_function("A.audio.paused && Math.abs(A.audio.currentTime-A.audio.duration*.60)<.8")
        p.locator('.fpx-play').click();p.wait_for_function("S.playing && !A.audio.paused && A.audio.currentTime>14.7")
        if mobile:
            for pane in ['lyrics','queue']:
                b=p.locator('#mfp-tabs [data-pane='+pane+']')
                b.click();assert b.get_attribute('aria-selected')=='true'
                snap(p,label+'-'+pane)
            assert p.locator('#fpq').inner_text().find(TITLES[2])>=0
        else:
            if not p.locator('#fpq').is_visible():p.locator('#fpx-queue-btn').click()
            assert p.locator('#fpq').is_visible();snap(p,label+'-queue')
        p.evaluate("closeFP()")
        # No account data; Top's rendering tested with fake leaderboard.
        test_top(p,mobile,label)
        more(p,'settings')
        assert visible(p,'#settabs [data-stab=sound]')
        p.locator('#settabs [data-stab=sound]').click()
        overflow(p);snap(p,label+'-settings')
        assert not errs,errs
        print('PASS',label,'offline import, menu→queue, pause/seek, Player/Lyrics/Queue, Top, Settings',flush=True)
    finally:
        ctx.close()

if __name__=='__main__':
 with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    failure=[]
    cases=[(320,640,True,False),(360,780,True,False),(390,844,True,False),(430,932,True,False),(390,844,True,True),(1366,800,False,False)]
    for case in cases:
        try: run(browser,*case)
        except Exception as e:
            failure.append((case,str(e)));print('FAIL',case,str(e),flush=True);traceback.print_exc()
    browser.close()
    assert not failure,failure
