"""Offline application smoke. python tests/player-room-smoke.py dist /path/to/chromium

Synthetic WAVs and local responses only. No account, external service or sound device.
"""
import sys
errors = []
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
import json,wave,io,mimetypes
root=Path(sys.argv[1]).resolve()
def handler(route):
    parsed=urlparse(route.request.url)
    if parsed.hostname!="meowave.test":return route.abort()
    path=(root/parsed.path.lstrip("/")).resolve()
    if not path.is_relative_to(root):return route.abort()
    if path == root:path=root/'index.html'
    if path.is_file():return route.fulfill(path=path,content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
    return route.fulfill(status=404,body="nothing here")
def boot(browser,mobile=False,tauri=False):
    c=browser.new_context(viewport={'width':390,'height':844} if mobile else {'width':1366,'height':840},has_touch=mobile,reduced_motion="reduce",service_workers="block")
    c.route("**/*",handler)
    p=c.new_page()
    p.on("pageerror",lambda e:errors.append(str(e)[:180]))
    p.set_default_timeout(5000)
    p.add_init_script("""if(!localStorage.getItem('meowave'))localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'ru',lite:true}));""")
    if tauri:p.add_init_script("""window._events=[];window._calls=[];window.mocks={};window.__TAURI__={core:{invoke:async (cmd,q)=>{_calls.push([cmd,q]); const f=mocks[cmd];if(f)return f(q); if(cmd==='stream_info')return {port:18921}; if(cmd==='audio_caps')return {ok:false};if(cmd==='list_connected_services')return [];if(cmd==='api_search')return {tracks:[]};if(cmd==='has_ffmpeg')return false;if(cmd==='get_supabase_config')return null; if(cmd==='spotify_available')return false; return null}},event:{listen:async(name,cb)=>{_events.push([name,cb]);return ()=>{}}}}""")
    p.goto("https://meowave.test/"+("?mobile=1" if mobile else ""))
    p.wait_for_function('window.MW_LEGACY_READY && typeof S!=="undefined"',timeout=10000)
    p.wait_for_timeout(350)
    return p
def add_files(p):
    data=io.BytesIO()
    with wave.open(data,'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(8000)
        f.writeframes(bytes(8000*2*20))
    with p.expect_file_chooser(timeout=3000) as chooser:
        p.evaluate("pickLocal()")
    chooser.value.set_files([{"name":"Kotar - "+n+".wav","mimeType":"audio/wav","buffer":data.getvalue()} for n in "ABC"])
    p.evaluate("async()=>{await setTrack(TRACKS[0],true,false,'loc')}")
    p.wait_for_timeout(180)
def status(p):
    return p.evaluate("()=>[S.current?.t,queue.map(x=>x.t),PREV_STACK.map(x=>x.t),S.pos,S.playing,A.audio?.error?.message]")
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],headless=True,args=["--disable-gpu","--mute-audio","--disable-background-networking","--disable-sync","--autoplay-policy=no-user-gesture-required"])

    p=boot(browser)
    add_files(p)
    p.evaluate("""()=>{go('library');document.querySelector('#libtabs [data-tab=loc]').click()}""")
    p.wait_for_function("TRACKS[0].d===20&&document.querySelector('#libbody .row .dur').textContent==='0:20'")
    def click_next(key):
        p.locator('#'+key).click()
        p.wait_for_timeout(175)
    click_next('next')
    assert status(p)[0]=='B',status(p)
    p.evaluate("toggle()")
    p.wait_for_timeout(400)
    click_next('prev')
    assert p.evaluate("()=>[S.current.t,S.playing,A.audio.paused,queue[0]?.t]")==['A',False,True,'B'],status(p)
    click_next('next')
    assert status(p)[0]=='B',status(p)
    click_next('next')
    click_next('next')
    assert p.evaluate("()=>[S.current.t,S.playing,A.audio.paused]")==['C',False,True],status(p)
    p.locator('#libbody [data-rmlocal]').first.click(force=True)
    assert p.evaluate("()=>TRACKS.filter(t=>t.s==='local').map(t=>t.t)")==['B','C']
    assert status(p)[0]=='C'
    print('Local picker, duration, transport, removal OK')
    hearts=p.evaluate("""()=>{
     const tracks=["sc","ym"].map(s=>({s,id:"999",t:"test "+s,a:"abc",mode:"local",d:60,fav:false}));TRACKS.push(...tracks);
     const box=document.getElementById("sres");box.innerHTML=tracks.map(t=>row(t)).join("");
     const buttons=box.querySelectorAll("[data-fav]");buttons[0].click();
     return [...buttons].map(b=>b.getAttribute("aria-pressed"))
    }""")
    assert hearts==["true","false"],hearts
    p.close()
    p=boot(browser,tauri=True)
    add_files(p)
    stale=p.evaluate("""async()=>{
      const initial=ensureStreamPort;let resume;STREAM_PORT=null;
      ensureStreamPort=()=>new Promise(r=>resume=r);
      const old=setTrack({mode:'local',s:'local',id:'waiting',t:'Waiting'},true,false,'waiting');
      await setTrack(TRACKS[1],true,false,'search');
      resume(12345);await old;ensureStreamPort=initial;
      return [S.current.t,PLAYCTX.key];
    }""")
    assert stale==['B','search'],stale
    paused=p.evaluate("""async()=>{
      let release;NA.pend=new Promise(r=>release=r); S.x.fadePP=false;
      await setTrack(TRACKS[2],true,false,'loc');
      toggle();NA.pend=null;release();
      await new Promise(r=>setTimeout(r,370));return [S.playing,A.audio.paused]
    }""")
    assert paused==[False,True],paused
    urls=p.evaluate("""async()=>{
      mocks.spotify_public_playlist_tracks=async()=>[];mocks.ytm_playlist_tracks=async()=>[];
      await search("https://open.spotify.com/playlist/ABcdEf42Zq?si=PQRS");
      await search("https://music.youtube.com/playlist?list=PLabcDEF12G");
      return _calls.filter(([cmd])=>cmd==='spotify_public_playlist_tracks'||cmd==='ytm_playlist_tracks').map(x=>x[1].urlOrId)
    }""")
    assert 'ABcdEf42Zq' in urls[0] and 'PLabcDEF12G' in urls[1],urls
    print('Favorite scope, late playback, search URLs OK')
    p.close()

    p=boot(browser,tauri=True)
    add_files(p)
    p.evaluate("""()=>{window.lyWait={};mocks.lyrics_get=({id})=>new Promise(r=>lyWait[id]=r);S.fpMode='lyric'; S.x.fpPane='lyrics'; openFP()}""")
    p.wait_for_timeout(170)
    overlap=p.evaluate("""async()=>{
      await setTrack(TRACKS[1],true,false,'loc');
      const [a,b]=TRACKS;
      lyWait[b.id]({source:'lrclib',synced:true,lines:[{at:0.1,text:'TEST B'}]}); await new Promise(r=>setTimeout(r,20));
      lyWait[a.id]({source:'lrclib',synced:true,lines:[{at:0.1,text:'TEST A'}]}); await new Promise(r=>setTimeout(r,20));
      await setTrack(a,true,false,'loc'); renderFP();
      return [lyricsFor(a),lyricsFor(b),document.querySelector('#fplyr')?.textContent.slice(0,75),_calls.filter(([cmd])=>cmd==='lyrics_get').length]
    }""")
    assert overlap[0]['state']=='done' and overlap[1]['state']=='done' and 'TEST A' in overlap[2],overlap
    edited=p.evaluate("""()=>{
     const write=txt=>{openLyricEditor(S.current);document.querySelector("#lyric-edit-text").value=txt; document.querySelector('#lyric-edit-save').click()};
     write('[00:01.00] SAME\\n[00:02.00] OLD');
     const dom=()=>[...document.querySelectorAll('#fplyr p[data-at]')].map(e=>[e.textContent,e.dataset.at]);
     const before=dom();write('[00:01.00] SAME\\n[00:03.00] NEW');
     return [before,dom(),lyricsFor(S.current).lines]
    }""")
    offset=p.evaluate("""()=>{const l=parseLrc('[ar:Kotar]\\n[offset:+250]\\n[00:10.00] TEST');return l}""")
    assert edited[1][1]==["NEW","3"],edited
    assert offset["lines"]==[{"at":9.75,"text":"TEST"}],offset
    print("Lyrics async, editing, timestamps OK")
    p.evaluate("closeFP()")
    print("room start",p.evaluate("""()=>{let calls=[];
      const old=seekSeconds;seekSeconds=pos=>{calls.push(pos);old(pos)};window.seekLog=calls;
      SOC.room={id:'testR',playing:false,position:2,track:TRACKS[2]};SOC.roomRole='owner';RMX.host=true;
      return rmAct("play",{dataset:{}}).then(()=>[S.current.t,window.seekLog])
    }"""))
    p.wait_for_timeout(750)
    print("room t=0.75",status(p),p.evaluate("window.seekLog"))
    p.wait_for_timeout(7250)
    print("room t=8s",status(p),p.evaluate("window.seekLog"))
    p.wait_for_timeout(1550)
    print("room t=9.55s",status(p),p.evaluate("window.seekLog"))
    assert p.evaluate("window.seekLog")==[2] and status(p)[3]>9,status(p)
    p.close()

    p=boot(browser)
    lease=p.evaluate("""async()=>{
      const log=[];toast=msg=>log.push(msg);renderRooms=()=>{};
      const room={id:'test',owner_id:'someone'};sbUser={id:'me'};SOC.room=room;SOC.roomRole='listener';rmEmbed=false;
      sb={rpc:async()=>({error:{message:'offline'}}),from(name){return {select(){return this},eq(){return this},order(){return this},limit(){return this},
       maybeSingle(){return Promise.resolve({data:room})},then(resolve){resolve(name==='room_members'?{error:Error('offline'),data:null}:{data:[]})}}}};
      await refreshRoomState();await roomHeartbeat();const offline=SOC.room?.id;
      sb.rpc=async()=>({data:{active:true,role:'dj',owner_id:'someone'}});await roomHeartbeat();
      const ok=SOC.roomRole;sb.rpc=async()=>({data:{active:false}});await roomHeartbeat();
      sb=null;sbUser=null;return [offline,ok,SOC.room,log]
    }""")
    assert lease[:3]==['test','dj',None],lease
    avatar=p.evaluate("""async()=>{
     const log=[];toast=msg=>log.push(msg);
     openCropper=async()=>({blob:new Blob(['mock'],{type:'image/png'}),ext:'png',type:'image/png',dataUrl:'data:image/png;base64,QQ=='});
     let stage='storage';const old='https://meowave.test/previous.png';
     S.avatar=old;sbUser={id:'mock-user'};sbProfile={avatar_url:old};
     sb={rpc:async()=>({data:{avatars_ready:false}}),storage:{from:()=>({
       upload:async()=>stage==='storage'?{error:{statusCode:403}}:{},
       getPublicUrl:()=>({data:{publicUrl:'https://meowave.test/new.png'}})
     })},from:()=>({upsert:async()=>stage==='row'?{error:{message:'row rejected'}}:{}})};
     const sequence=[];for(const value of ['storage','row','ok']){
       stage=value;sequence.push([await uploadAvatar({}),S.avatar]);
     }sb=null;sbUser=null;return [sequence,log]
    }""")
    assert [r[0] for r in avatar[0]]==[False,False,True] and [r[1].split('/')[-1] for r in avatar[0]]==['previous.png','previous.png','new.png'],avatar
    assert 'avatars' in avatar[1][0],avatar
    print("Lease confirmation, outage recovery, Storage preflight and profile ack OK")
    p.close()
    p=boot(browser,mobile=True)
    add_files(p)
    p.evaluate("()=>{document.querySelector('#lang [data-v=en]').click();go('home')}")
    p.wait_for_function("document.querySelector('.m-hero-art').getAttribute('aria-label')==='Open player'")
    p.locator('.m-hero-art').focus()
    p.keyboard.press('Enter')
    p.wait_for_function("document.querySelector('#fp').dataset.open==='true'")
    assert p.locator('#mfp-tabs [data-pane=queue]').text_content()=='Queue'
    p.evaluate("""()=>{const el=document.querySelector('#fpx-cover');for(const [type,x] of [['touchstart',315],['touchmove',120],['touchend',60]]){
      const t=new Touch({identifier:1,target:el,clientX:x,clientY:270});
      el.dispatchEvent(new TouchEvent(type,{bubbles:true,touches:type==='touchend'?[]:[t],changedTouches:[t]}))}}""")
    p.wait_for_timeout(350)
    assert status(p)[0]=='B',status(p)
    print("Language, keyboard and one-track swipe OK")
    p.close()
    browser.close()
    assert not errors,errors[:5]
