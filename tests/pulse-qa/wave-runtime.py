"""Independent runtime E2E for the app-owned Wave.
Usage: python wave-runtime.py DIST CHROMIUM SCREENSHOTS
All files are short digital-silence WAV fixtures with invented metadata.
Every request outside the local built UI is blocked; no account or provider
is used. The production UI controls are the entry points under test.
"""
import json,time,traceback,os
from interface import *
CFG='mw.wave.settings.v2'; FB='mw.wave.feedback.v1'
NAMES=['First Light QA','Second Window QA','Quiet Room QA','Far Shore QA','Last Lantern QA','Cloud Test QA','Wide Field QA','Night Test QA']
FILES=[{'name':'Synthetic Artist '+str(i%4)+' - '+name+'.wav','mimeType':'audio/wav','buffer':silence(6)} for i,name in enumerate(NAMES)]
MODE_KEY='[data-wvk="mode"][data-wvv="{mode}"]'
def state(p):
    return p.evaluate("""()=>({
      key:PLAYCTX?.key||'',id:String(S.current?.id??''),title:S.current?.t||'',
      source:S.current?.s||'',playing:!!S.playing,paused:A.audio?.paused??true,
      time:A.audio?.currentTime||0,queue:queue.map(t=>({source:t.s,id:String(t.id),title:t.t})),
      snap:window.MWOwnWave?.snapshot?.()??null
    })""")
def settings(p):
    return p.evaluate("(k)=>{try{return JSON.parse(localStorage.getItem(k)||'{}')}catch{return {}}}",CFG)
def feedback(p):
    return p.evaluate("(k)=>{try{return JSON.parse(localStorage.getItem(k)||'{}')}catch{return {}}}",FB)
def trackkey(st):
    # The application deliberately hashes the picker file identity before
    # recording tastes; actual transport IDs are never persisted as paths.
    snap=st.get('snap') or {}
    ref=snap.get('current') or {}
    assert ref.get('id'),('No privacy-safe recommendation identity',st)
    return json.dumps([st['source'],ref['id']],ensure_ascii=False,separators=(',',':'))
def feedback_value(p,st,field,want):
    k=trackkey(st)
    p.wait_for_function("""([storage,key,field,want])=>{
      try{const x=JSON.parse(localStorage.getItem(storage)||'{}').tracks?.[key]?.[field];
      return typeof want==='number'?typeof x==='number'&&x>=want:x===want}catch{return false}
    }""",arg=[FB,k,field,want])
    return feedback(p)['tracks'][k]
def sheet_open(p):
    if not p.locator('#wvs').count() or p.locator('#wvs').get_attribute('data-open')!='true':
        control=next((x for x in ['#focus-sources','#focus-wave-tune','#wv-tune'] if visible(p,x)),None)
        assert control,'no visible Wave settings shortcut'
        p.locator(control).click()
    p.wait_for_function("document.querySelector('#wvs')?.dataset.open==='true'")
    p.locator('#wvs').wait_for(state='visible')
def sheet_close(p):
    if p.locator('#wvs').count() and p.locator('#wvs').get_attribute('data-open')=='true':p.locator('#wvs-x').click()
    p.wait_for_function("document.querySelector('#wvs')?.dataset.open!=='true'")
    p.locator('#wvs').wait_for(state='hidden')
def set_mode(p,mode):
    sheet_open(p)
    p.locator(MODE_KEY.format(mode=mode)).click()
    p.wait_for_function("([storage,m])=>JSON.parse(localStorage.getItem(storage)||'{}').mode===m",arg=[CFG,mode])
def set_local(p,enabled):
    sheet_open(p)
    n=p.locator('#wave-source-local')
    if n.get_attribute('type')=='checkbox':n.set_checked(enabled)
    else:
        n.click()
    p.wait_for_function("([storage,on])=>JSON.parse(localStorage.getItem(storage)||'{}').sources?.includes('local')===on",arg=[CFG,enabled])
def set_range(p,sel,target):
    n=p.locator(sel);n.wait_for(state='visible')
    lo=int(n.get_attribute('min') or 0);step=int(n.get_attribute('step') or 1)
    n.focus();p.keyboard.press('Home')
    for _ in range(round((target-lo)/step)):p.keyboard.press('ArrowRight')
    assert abs(int(n.input_value())-target)<step,(sel,n.input_value(),target)
def service_unavailable(p,label):
    p.locator('[data-nav=home]').click()
    original=state(p)
    set_mode(p,'service')
    p.wait_for_function("document.querySelector('#wvs-go')?.disabled")
    reason=p.locator('#wave-runtime-status').inner_text().strip()
    assert reason,'service unavailable has no visible explanation'
    sheet_close(p)
    # Main CTA must explain/open the sheet, never start local own-mode.
    if not p.locator('#start').is_disabled():p.locator('#start').click()
    p.wait_for_timeout(250)
    after=state(p)
    assert after['id']==original['id'] and not after['playing'],(label,reason,original,after)
    if visible(p,'#wvs'):sheet_close(p)
    print('PASS',label,'service unavailable without silent local fallback:',reason,flush=True)
def pick(p):
    p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
    with p.expect_file_chooser(timeout=6500) as ft:
        p.locator('#pulse-add-files').click()
    ft.value.set_files(FILES)
    p.wait_for_function("TRACKS.filter(t=>t.s==='local').length>="+str(len(FILES)))
    if not p.evaluate("document.querySelector('#v-home').dataset.active==='true'"):
        p.locator('[data-nav=home]').click()
def next_state(p,prev,timeout=9000):
    p.wait_for_function("""old=>((String(S.current?.id??'')!==old)&&S.playing&&!A.audio?.paused)||
      (!S.playing&&queue.length===0)""",arg=prev['id'],timeout=timeout)
    return state(p)
def click_like(p,mobile):
    if visible(p,'#np .heart'):
        p.locator('#np .heart').click();return
    open_player(p,mobile)
    p.locator('#fpx-like').click()
    p.evaluate("closeFP()")
def click_dislike(p,mobile):
    if visible(p,'#npdislike'):
        p.locator('#npdislike').click();return
    open_player(p,mobile)
    p.locator('#fpx-more').click()
    act=p.locator('[data-ctx="dislike"],[data-ctx="dis"]').first
    act.wait_for(state='visible');act.click()
    if visible(p,'#fp[data-open="true"]'):p.evaluate("closeFP()")
def setup_remote_traps(p):
    p.evaluate("""()=>{
      window.qaWaveRemote={search:0,radio:0,events:[]};
      // These actual legacy functions are irrelevant to local-only mode.
      // Trap any accidental fallback without allowing it to access a network.
      if(typeof searchRemote==='function'){
        const real=searchRemote;
        searchRemote=async (...args)=>{qaWaveRemote.search++;qaWaveRemote.events.push('searchRemote');return []}
      }
      if(typeof fetchRadioTracks==='function'){
        fetchRadioTracks=async(...args)=>{qaWaveRemote.radio++;qaWaveRemote.events.push('fetchRadioTracks');return []}
      }
    }""")
def ensure_no_remote(p):
    c=p.evaluate("qaWaveRemote")
    assert c['search']==0 and c['radio']==0,c
def run(browser,mobile):
    w,h=(390,844) if mobile else (1366,800)
    label='mobile' if mobile else 'desktop'
    ctx,p,errs=boot(browser,w,h,mobile,reduced='reduce')
    external=[]
    p.on('request',lambda r: external.append(r.url) if urlparse(r.url).scheme in ('http','https') and urlparse(r.url).hostname!='meowave.test' else None)
    try:
        p.wait_for_function("!!window.MWOwnWave?.snapshot")
        # No music accounts, no sources apart from validated local files.
        setup_remote_traps(p)
        service_unavailable(p,label+' empty')
        set_mode(p,'meowave')
        set_local(p,False)
        p.wait_for_function("document.querySelector('#wvs-go')?.disabled")
        reason=p.locator('#wave-runtime-status').inner_text().strip()
        assert reason
        set_local(p,True)
        set_range(p,'#wave-discovery',65);set_range(p,'#wave-diversity',85)
        s=settings(p);assert s['mode']=='meowave' and s['sources']==['local'] and s['discovery']==65 and s['diversity']==85,s
        sheet_close(p)
        pick(p)
        # Import doesn't autoplay an unrequested Wave. Test service mode
        # again with real playable files available: local fallback forbidden.
        service_unavailable(p,label+' with local files')
        set_mode(p,'meowave');set_local(p,True);sheet_close(p)
        p.locator('#start').click()
        p.wait_for_function("S.playing && !A.audio.paused && A.audio.currentTime>.1 && PLAYCTX.key==='wave'",timeout=9000)
        first=state(p)
        assert first['source']=='local' and first['title'] in NAMES,first
        assert first['queue'] and all(t['source']=='local' for t in first['queue']),first
        feedback_value(p,first,'plays',1)
        initial=feedback(p)['tracks'][trackkey(first)]['plays']
        heard={first['id']};transitions=[first['title']]
        # Pause/resume is not a new recommendation impression or start.
        p.locator('#play').click();p.wait_for_function("!S.playing && A.audio.paused")
        p.wait_for_timeout(350)
        p.locator('#play').click();p.wait_for_function("S.playing && !A.audio.paused")
        p.wait_for_timeout(250)
        assert feedback(p)['tracks'][trackkey(first)]['plays']==initial,'duplicate start on resume'
        # Actual natural media end (not manually calling next/end or faking ticks).
        second=next_state(p,first,timeout=10500)
        assert second['id']!=first['id'] and second['playing'],(first,second)
        feedback_value(p,first,'completions',1)
        assert feedback(p)['tracks'][trackkey(first)]['shortSkips']==0
        assert second['id'] not in heard;heard.add(second['id']);transitions.append(second['title'])
        feedback_value(p,second,'plays',1)
        # Explicit user skip while the second file is truly playing.
        p.locator('#next').click()
        third=next_state(p,second)
        assert third['id'] not in heard and third['playing'],third
        heard.add(third['id']);transitions.append(third['title'])
        feedback_value(p,second,'shortSkips',1)
        # Like and dislike are actual UI controls and real persisted feedback.
        click_like(p,mobile);feedback_value(p,third,'liked',True)
        click_dislike(p,mobile);feedback_value(p,third,'liked',False)
        fourth=next_state(p,third)
        assert fourth['id'] not in heard and fourth['playing'],fourth
        heard.add(fourth['id']);transitions.append(fourth['title'])
        current=fourth
        # The local pool is finite. A Wave may stop, not loop indefinitely.
        for _ in range(len(NAMES)+2):
            assert all(t['source']=='local' and t['id'] not in heard for t in current['queue']),(heard,current)
            if not current['playing']:break
            p.locator('#next').click()
            following=next_state(p,current)
            if not following['playing']:
                current=following;break
            assert following['id'] not in heard,'repeated a heard recording before session exhaustion'
            heard.add(following['id']);transitions.append(following['title']);current=following
        assert not current['playing'] and current['queue']==[],current
        p.wait_for_timeout(400)
        assert not state(p)['playing'],'exhausted Wave unexpectedly restarted'
        print('PASS',label,'finite Wave',transitions,'never repeated; actual finished/skip/like/dislike feedback',flush=True)
        ensure_no_remote(p)
        # Explicit restart is a new intent/session. Dislike remains excluded.
        p.locator('[data-nav=home]').click();p.locator('#start').click()
        p.wait_for_function("S.playing && !A.audio.paused && PLAYCTX.key==='wave'")
        again=state(p)
        assert again['id']!=third['id'] and all(x['id']!=third['id'] for x in again['queue']),again
        # Changing available source/settings must retire future old candidates.
        set_local(p,False);sheet_close(p)
        before=state(p)
        if before['playing']:
            p.locator('#next').click()
            p.wait_for_timeout(500)
        after=state(p)
        assert after['id']==before['id'] and not after['playing'] and not after['queue'],(before,after)
        p.wait_for_timeout(300)
        assert not state(p)['playing'],'stale Wave fill restarted playback'
        set_mode(p,'meowave');set_local(p,True);sheet_close(p)
        # Real quick transition: initiate Next at the last scheduled item,
        # then select another imported row in the same event turn. Old
        # generation's asynchronous extension must not append to new context.
        p.locator('#start').click()
        p.wait_for_function("S.playing&&PLAYCTX.key==='wave'")
        for _ in range(len(NAMES)+1):
            x=state(p)
            if len(x['queue'])<=1:break
            p.locator('#next').click();next_state(p,x)
        p.locator('[data-nav=library]').click()
        if p.locator('#libtabs [data-tab=loc]').get_attribute('aria-selected')!='true':
            p.locator('#libtabs [data-tab=loc]').click()
        current_id=state(p)['id']
        chosen=p.locator('#libbody .row').evaluate_all("(es,old)=>es.find(e=>e.dataset.track!==old)?.dataset.track",current_id)
        assert chosen
        row=p.locator('#libbody .row').filter(has=p.locator('.meta b'))
        assert row.count()>0
        # The two observed controls receive real click dispatches, in one
        # task, to stress obsolete Promise completion after context change.
        p.evaluate("(id)=>{document.getElementById('next').click();[...document.querySelectorAll('#libbody .row')].find(e=>e.dataset.track===id)?.querySelector('.meta b')?.click()}",chosen)
        p.wait_for_function("id=>String(S.current?.id)===id&&PLAYCTX.key!=='wave'",arg=chosen)
        p.wait_for_timeout(600)
        x=state(p);assert x['id']==chosen and x['key']!='wave',x
        ensure_no_remote(p)
        assert not external,('unexpected remote request attempts after local-only boot',external[:8])
        print('PASS',label,'source reconfiguration and rapid context switch preserve new intent',flush=True)
        p.locator('#play').click() if state(p)['playing'] else None
        p.locator('[data-nav=home]').click()
        set_mode(p,'service');sheet_close(p)
        assert settings(p)['mode']=='service'
        p.reload();p.wait_for_function("window.MW_LEGACY_READY&&window.MWOwnWave?.snapshot")
        p.wait_for_function("document.querySelector('#ob').hidden")
        s=settings(p)
        assert s['mode']=='service' and s['sources']==['local'] and s['discovery']==65 and s['diversity']==85,s
        assert feedback(p)['tracks'][trackkey(third)]['liked'] is False
        external.clear();setup_remote_traps(p)
        service_unavailable(p,label+' after reload')
        ensure_no_remote(p)
        assert not external,('unexpected remote request attempts after reload',external[:8])
        assert not errs,errs
        print('PASS',label,'mode/settings and actual feedback persist across reload; no remote fallback',flush=True)
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    cases=[True] if os.getenv('MEOWAVE_RUNTIME_ONLY')=='mobile' else [False] if os.getenv('MEOWAVE_RUNTIME_ONLY')=='desktop' else [False,True]
    for mobile in cases:
        try:run(browser,mobile)
        except Exception as e:failures.append((mobile,str(e)));print('FAIL',mobile,e,flush=True);traceback.print_exc()
    browser.close();assert not failures,failures
