"""Actual Artist library/search/detail browser regression. Synthetic metadata only.
python tests/artist-profile-smoke.py DIST CHROMIUM [SCREENSHOT_DIR]
Native calls are mocked; every external request is blocked. No remote audio is played.
"""
import base64, io, mimetypes, sys, wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root=Path(sys.argv[1]).resolve()
screens=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if screens:screens.mkdir(parents=True,exist_ok=True)
host="artist-smoke.test"
ua="Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36"
bright="data:image/svg+xml;base64,"+base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="650"><rect width="1000" height="650" fill="#eceae0"/><circle cx="650" cy="200" r="220" fill="#c6c5ba"/></svg>').decode()

def serve(r):
    u=urlparse(r.request.url)
    if u.hostname!=host:return r.abort()
    f=(root/(u.path.lstrip("/") or "index.html")).resolve()
    if not f.is_file() or root not in f.parents:return r.fulfill(status=404,body="")
    r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")

fixture=r"""()=>{
const n="Duplicate Artist";
const longName="Long Meridian Experimental Artist With A Very Long Invented Name";
window.artistFixture={calls:[],holds:{},plays:[],n,longName,bright:BRIGHT};
const top=(id,name=n)=>({id:"top-"+id,s:"sp",mode:"remote",t:"Fixture top "+id,a:name,d:30});
const artist=(id,name=n,s="sp")=>({kind:"artist",id,s,t:name,sub:"Fixture "+id,art:id==="empty"?"https://artist-smoke.test/missing.png":null});
const cards=[artist("A"),artist("B"),artist("dz-id",n,"dz"),artist("empty","Empty Fixture"),artist("long",longName),artist("mismatch","Wrong Source Fixture")];
window.__TAURI__={core:{invoke:async(cmd,q)=>{
 artistFixture.calls.push([cmd,q]);
 if(cmd==="stream_info")return {port:18921};
 if(cmd==="list_connected_services")return [];
 if(cmd==="has_ffmpeg")return true;
 if(cmd==="api_search")return {tracks:[]};
 if(cmd==="search_cards")return [{title:"artists",cards}];
 if(cmd==="artist_profile"){
  if(q.spId==="A")return new Promise(r=>artistFixture.holds.A=()=>r({id:"A",source:"sp",name:n,top:[top("A")]}));
  if(q.spId==="B")return {id:"B",source:"sp",name:n,top:[top("B")]};
  if(q.spId==="empty")return {id:"empty",source:"sp",name:"Empty Fixture"};
  if(q.spId==="mismatch")return {id:"unrelated",source:"dz",name:"Wrong Source Fixture",top:[top("wrong")]};
  if(q.spId==="long")return {id:"long",source:"sp",name:longName,header:BRIGHT,verified:true,followers:12345,top:[top("long",longName)],bio:"Fictional artist biography only. ".repeat(55),cities:[{city:"Very Long Invented City Name",country:"X",n:42}]};
  return {source:"dz",name:q.name,top:[]};
 }
 return null;
}},event:{listen:async()=>()=>{}}};
}"""

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=["--no-sandbox","--mute-audio","--disable-background-networking"])
    for width,height,mobile in ((1366,800,False),(320,640,True),(390,844,True)):
        opts=dict(viewport={"width":width,"height":height},service_workers="block",reduced_motion="reduce")
        if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=ua)
        c=browser.new_context(**opts);c.route("**/*",serve)
        p=c.new_page();errs=[];p.on("pageerror",lambda e:errs.append(str(e)))
        p.add_init_script('localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true,theme:"dark"}));const BRIGHT='+repr(bright)+';('+fixture+')();')
        p.goto("https://"+host+"/?mobile="+str(int(mobile)))
        p.wait_for_function("window.MW_LEGACY_READY&&window.openArtistPage")
        p.evaluate("""()=>{
          const local={id:'local-dupe',s:'local',a:artistFixture.n,t:'Private local track',mode:'local',d:180,path:'/fixture/private.wav'};
          TRACKS.push(local,{id:'cache-only',s:'sp',a:'Unstored Artist',t:'Unstored metadata',mode:'remote',d:30});
          FAV_ARTISTS.push('Followed Empty Artist');
          SERVICES.forEach(x=>{x.on=x.id==='local'||x.id==='sp'||x.id==='ytm';x.conn=x.on});renderSrv();
        }""")
        assert p.evaluate("artistList().some(a=>a.name===artistFixture.n)&&!artistList().some(a=>a.name==='Unstored Artist')")
        # Local native artist link never invokes a remote lookup.
        p.locator("[data-nav=library]").click();p.locator("#libtabs [data-tab=loc]").click()
        p.locator("#libbody [data-art-link]").filter(has_text="Duplicate Artist").focus();p.keyboard.press("Enter")
        p.wait_for_selector("#arttitle")
        assert p.locator("#arttitle").text_content()=="Duplicate Artist"
        assert p.evaluate("artistFixture.calls.filter(x=>x[0]==='artist_profile').length===0")
        assert p.locator(".artist-local-art .material-symbols-rounded").is_visible()
        fol=p.locator("#artfav");fol.focus();p.keyboard.press("Space")
        assert fol.get_attribute("aria-pressed")=="true" and fol.evaluate("e=>document.activeElement===e")
        p.locator("#artback").click();p.wait_for_function("S.tab==='loc'&&S.view==='library'")
        p.locator("#libtabs [data-tab=art]").click()
        assert p.locator("#libbody [data-artist]").count()==2
        if screens:p.locator(".artist-library-grid").screenshot(path=str(screens/f"{width}-library-artists.png"))
        p.locator("#libbody [data-artist='Followed Empty Artist']").click()
        assert p.locator(".artist-empty").is_visible()
        assert p.locator("#artplay").count()==0
        p.locator("#artback").click()
        # Real search includes both the local card and independent provider IDs.
        p.locator("[data-nav=search]").click();q=p.locator("#q");q.fill("Duplicate");q.press("Enter")
        p.wait_for_function("document.querySelectorAll('#sres .hs-card.is-artist').length>=7")
        p.locator("#sres [data-s2f=artists]").click()
        if mobile:
            assert p.locator("#sres .s2-sec[data-sec=artists] .hs-row").evaluate("e=>getComputedStyle(e).gridTemplateColumns.split(' ').length")==2
        original=p.locator("#sres [data-artist-origin=library]").filter(has_text="Duplicate Artist")
        assert original.count()==1
        assert p.locator("#sres [data-card]").filter(has_text="Duplicate Artist").count()==3
        original.click();p.wait_for_selector("#arttitle")
        assert p.evaluate("artistFixture.calls.filter(x=>x[0]==='artist_profile').length===0")
        if screens:p.locator(".artist-local-header").screenshot(path=str(screens/f"{width}-local-hero.png"))
        p.locator("#artback").click();p.wait_for_function("S.view==='search'&&document.getElementById('q').value==='Duplicate'")
        # Deferred A, visible B, delayed A completion: playback must be B.
        p.locator("#sres [data-card]").filter(has_text="Fixture A").click();p.wait_for_function("typeof artistFixture.holds.A==='function'")
        p.locator("[data-dcback]").click();p.wait_for_function("S.view==='search'")
        p.locator("#sres [data-card]").filter(has_text="Fixture B").click()
        p.wait_for_function("document.querySelector('#dcbody .row .meta b')?.textContent==='Fixture top B'")
        p.evaluate("artistFixture.holds.A()");p.wait_for_timeout(200)
        assert p.evaluate("listFor(document.querySelector('#dcbody .rows[data-listctx]').dataset.listctx).map(t=>t.id).join(',')==='top-B'")
        p.evaluate("""()=>{window.setTrack=(tr,...rest)=>{artistFixture.plays.push({id:tr.id,rest});return Promise.resolve()}}""")
        p.locator("[data-dcplay]").click();assert p.evaluate("artistFixture.plays.at(-1).id")== "top-B"
        # Unsupported provider uses clearly labelled name lookup, rather than faking exact ID.
        p.locator("[data-dcback]").click();p.locator("#sres [data-card]").filter(has_text="Fixture dz-id").click()
        p.wait_for_selector(".artist-lookup-note")
        assert "Profile by name" in p.locator(".artist-lookup-note").inner_text()
        assert p.evaluate("artistFixture.calls.filter(x=>x[0]==='artist_profile').at(-1)[1].spId===null")
        assert p.locator("[data-dcplay]").count()==0
        p.locator("[data-dcback]").click()
        # Empty provider metadata is explicit, rather than a blank hero and a fake Play action.
        p.locator("#sres [data-card]").filter(has_text="Fixture empty").click()
        p.wait_for_selector(".dc-src")
        assert "No tracks or releases yet" in p.locator("#dcbody").inner_text()
        assert p.locator("[data-dcplay],[data-dcradio]").count()==0
        p.locator("[data-dcback]").click()
        # Exact Spotify fallback to another provider is not displayed as that artist.
        p.locator("#sres [data-card]").filter(has_text="Fixture mismatch").click()
        p.wait_for_selector("[data-dcretry]")
        assert p.locator("[data-dcplay]").count()==0
        p.locator("[data-dcback]").click()
        # Responsive artist hero under intentionally bright synthetic artwork.
        p.locator("#sres [data-card]").filter(has_text="Fixture long").click()
        p.wait_for_selector(".dc-src")
        for theme in ("dark","light"):
            p.evaluate("setTheme",theme)
            p.wait_for_timeout(200)
            assert p.evaluate("""()=>{let a=document.querySelector('.dc-back').getBoundingClientRect(),b=document.querySelector('.dc-hero-txt').getBoundingClientRect(),h=document.querySelector('.dc-hero').getBoundingClientRect();return b.top>=a.bottom-1&&b.right<=h.right+1&&b.bottom<=h.bottom+1}""")
            assert p.evaluate("document.getElementById('v-discover').scrollWidth<=document.getElementById('v-discover').clientWidth+1")
            if screens:p.locator(".dc-hero").screenshot(path=str(screens/f"{width}-remote-hero-{theme}.png"))
        p.locator("[data-dcbio]").click();assert p.locator("[data-dcbio]").get_attribute("aria-expanded")=="true"
        assert not errs,errs
        print(width,"local artist privacy/library semantics, provider identity, stale queue, empty/error state and responsive metadata PASS",flush=True)
        c.close()
    # Browser/local entry point: play actual, original SILENCE from an
    # offline artist page; queue must contain the other track from that artist.
    for narrow_width,narrow_height in ((320,640),(390,844)):
        c=browser.new_context(viewport={"width":narrow_width,"height":narrow_height},service_workers="block",is_mobile=True,has_touch=True,user_agent=ua)
        c.route("**/*",serve);p=c.new_page()
        p.add_init_script('localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}))')
        p.goto("https://"+host+"/?mobile=1");p.wait_for_selector("html[data-focus-ready=true]",state="attached")
        p.locator("[data-nav=library]").click();p.locator("#libtabs [data-tab=loc]").click()
        buf=io.BytesIO()
        with wave.open(buf,"wb") as w:
            w.setparams((1,2,8000,0,"NONE","not compressed"))
            w.writeframes(bytes(16000*20))
        with p.expect_file_chooser() as picker:p.locator("#pulse-add-files").click()
        picker.value.set_files([{"name":"The North Meridian Experimental Ensemble - Still Current and an Extremely Long Invented Track Title.wav","mimeType":"audio/wav","buffer":buf.getvalue()},{"name":"The North Meridian Experimental Ensemble - Another Long Invented Track Name.wav","mimeType":"audio/wav","buffer":buf.getvalue()}])
        p.wait_for_function("document.querySelectorAll('#libbody .row').length===2")
        p.locator("#libtabs [data-tab=art]").click();p.locator("#libbody [data-artist='The North Meridian Experimental Ensemble']").click()
        assert p.evaluate("""()=>{const v=document.getElementById('v-library'),page=document.querySelector('.artist-local-page'),base=page.getBoundingClientRect();return v.scrollWidth<=v.clientWidth+1&&['.artist-local-header','.artist-local-actions','.artist-local-page .rows','.artist-local-page .row','#arttitle','#artplay','#artfav'].every(sel=>[...document.querySelectorAll(sel)].every(e=>{const r=e.getBoundingClientRect();return r.left>=base.left-1&&r.right<=base.right+1&&r.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1}))}""")
        if screens:p.locator(".artist-local-page").screenshot(path=str(screens/f"{narrow_width}-long-local-profile.png"))
        p.locator("#artplay").focus();p.keyboard.press("Enter")
        p.wait_for_function("PLAYCTX.key==='art:The North Meridian Experimental Ensemble'&&S.current?.a==='The North Meridian Experimental Ensemble'&&S.playing&&!A.audio.paused")
        assert p.evaluate("queue.some(t=>t.a==='The North Meridian Experimental Ensemble'&&t.id!==S.current.id)")
        print("Actual offline artist Play + same-artist queue of locally generated silence PASS",flush=True)
        c.close()
    browser.close()
