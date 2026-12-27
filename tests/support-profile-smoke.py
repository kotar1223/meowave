"""Verifies the real Profile UI with offline provider fixtures (no Telegram payments).
python tests/support-profile-smoke.py dist /path/to/chromium [optional-screenshot-directory]
"""
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()

def route(r):
    url = urlparse(r.request.url)
    if url.hostname != "meowave.test":
        return r.abort()
    f = (root / (url.path.lstrip("/") or "index.html")).resolve()
    if not f.is_relative_to(root) or not f.is_file():
        return r.fulfill(status=404, body="")
    return r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or "application/octet-stream")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[2], args=["--no-sandbox", "--disable-background-networking"])
    for mobile,width,height in ((False,1366,840),(True,390,844),(True,320,640)):
        size = {"width": width, "height": height}
        ctx = browser.new_context(service_workers="block", viewport=size, has_touch=mobile, is_mobile=mobile,
                                  **({"user_agent": "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36"} if mobile else {}))
        ctx.route("**/*",route)
        page = ctx.new_page()
        page.add_init_script('localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}))')
        page.goto("https://meowave.test/")
        page.wait_for_function("window.MW_LEGACY_READY && typeof S !== 'undefined'")
        page.evaluate("""async()=>{
          await loadBadgeCatalog();
          window.supportFake={stars:1000,linked:false,bot_username:'MeowaveTestBot'};
          window.supportCalls=[];window.wornWrites=[];
          window.publicEarned=['verified_supporter','supporter_plus'];
          window.publicWorn=['verified_supporter','supporter_plus'];
          const owned=()=>['supporter','verified_supporter','supporter_plus','patron'].filter((_,i)=>supportFake.stars>=[100,250,500,1000][i]);
          sbUser={id:'fixture',email:'me@example.invalid'};sbProfile={username:'Meowfriend',prefs:{}};sbStats={listen_seconds:0};
          S.equippedBadges=['verified_supporter','supporter_plus'];
          sb={
            supabaseUrl:'https://fixture.supabase.co',storage:{from(name){
              if(name!=='closed-beta')throw Error('wrong bucket');
              return {list:async()=>({data:[{id:'one',name:'meowave-beta.zip'},{id:null,name:'a_folder'}]}),
                createSignedUrl:async(path,ttl,opts)=>{supportCalls.push([path,ttl,opts]);return {data:{signedUrl:'https://fixture.supabase.co/storage/v1/object/sign/closed-beta/meowave-beta.zip?token=fixture'}}}};
            }},
            rpc:async(name,args)=>{
              supportCalls.push(name);
              if(name==='support_my_status')return window.noSchema?{error:{message:'unavailable'}}:{data:window.supportFake};
              if(name==='support_link_token'&&window.holdLink)return new Promise(r=>window.resolveLink=r);
              if(name==='support_link_token')return {data:'a'.repeat(48)};
              if(name==='support_has_beta')return {data:window.supportFake.stars>=1000};
              if(name==='support_patron_wall')return {data:[{username:'<Patron & Co>'}]};
              if(name==='set_equipped_badges'){window.wornWrites.push(args.ids);return {data:args.ids}}
              return {data:null};
            },
            from(name){
              let id=null;
              const q={select:()=>q,or:()=>q,eq:(key,v)=>{id=v;return q},
                maybeSingle:async()=>({data:name==='profiles'&&id==='friend'?{id:'friend',username:'Wavefriend',privacy:{},pinned_badges:['verified_supporter'],equipped_badges:publicWorn}:null}),
                then(done){const badges=id==='friend'?publicEarned:owned();
                  return Promise.resolve({data:name==='user_badges'?badges.map(badge_id=>({badge_id})):[],count:name==='user_badges'?badges.length:0}).then(done)}
              };return q;
            },
            auth:{}
          };
          await loadOwnedBadges();go('profile');renderProfile();
        }""")
        page.evaluate("""()=>{for(const [id,n] of [['friend-badge',2],['msg-badge',3]]){let b=document.getElementById(id);b.textContent=n;b.hidden=false;}window.dispatchEvent(new Event('mw:focus-account'))}""")
        more=page.locator("#nav-more-btn")
        page.wait_for_selector("#nav-more-btn .focus-more-notice")
        assert "Chats: 3. People: 2" in more.get_attribute("aria-label")
        page.evaluate("""()=>{document.getElementById('friend-badge').hidden=true;document.getElementById('msg-badge').hidden=true;}""")
        page.wait_for_selector("#nav-more-btn .focus-more-notice",state="detached")
        summary=page.locator("#mw-support>summary")
        summary.focus()
        page.evaluate("()=>{void askText('Fixture input','hello',{required:true})}")
        page.wait_for_selector("#modal[data-open=true]")
        assert page.evaluate("document.activeElement.id")== "modal-input"
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.id")== "modal-clear"
        page.keyboard.press("Enter")
        assert page.evaluate("document.activeElement.id==='modal-input' && document.getElementById('modal-input').value===''")
        page.keyboard.press("Tab");assert page.evaluate("document.activeElement.id")=="modal-cancel"
        page.keyboard.press("Escape")
        page.wait_for_function("document.activeElement===document.querySelector('#mw-support>summary')")
        summary.click()
        page.wait_for_selector("#mw-support [data-support-act=link]")
        assert page.locator("#mw-support .mw-support-tier[data-earned=true]").count()==4
        # Enter and Space toggle native details; neither starts/pauses playback.
        summary.focus();page.keyboard.press("Space")
        page.wait_for_function("!document.getElementById('mw-support').open")
        assert not page.evaluate("S.playing")
        page.keyboard.press("Enter")
        page.wait_for_selector("#mw-support [data-support-act=link]")
        refresh=page.locator("#mw-support [data-support-act=refresh]")
        refresh.focus();page.keyboard.press("Enter")
        page.wait_for_selector("#mw-support .mw-support-actions")
        page.wait_for_function("document.activeElement?.dataset.supportAct==='refresh'")

        # The same shipped transparent PNGs adapt to the selected palette.
        # All render paths share the tagged image helper, not a broad img rule.
        for mode in ("dark", "light"):
            page.evaluate("theme=>setTheme(theme)",mode)
            art=page.locator("#mw-support .mw-badge-art")
            assert art.count()==4
            page.wait_for_function("Array.from(document.querySelectorAll('#mw-support .mw-badge-art')).every(i=>i.complete&&i.naturalWidth===256&&i.naturalHeight===256)")
            filters=art.evaluate_all("els=>els.map(e=>getComputedStyle(e).filter)")
            assert filters==(["none"]*4 if mode=="dark" else ["brightness(0) invert(0.14)"]*3+["brightness(0.38)"]),filters
            assert page.locator("#profbody .uname .mw-badge-art").count()==2
            assert page.locator("#profbody .avatar .mw-badge-art, img.mw-badge-art:not([src*='assets/badges/'])").count()==0
            assert "Meowave supporter emblem" in page.locator("#mw-support").inner_text()
            if len(sys.argv)>3:
                page.locator("#mw-support").screenshot(path=str(Path(sys.argv[3])/f"unison-support-{'mobile' if mobile else 'desktop'}-{mode}.png"))
                page.locator("#profbody .pf2").screenshot(path=str(Path(sys.argv[3])/f"night-profile-{'mobile' if mobile else 'desktop'}-{mode}.png"))
        page.evaluate("setTheme('dark')")
        assert page.locator("#profbody .mw-support-check").is_visible()
        assert page.locator("#profbody .mw-profile-name").evaluate("(e)=>{const a=e.querySelector('b').getBoundingClientRect(),b=e.querySelector('.mw-support-check').getBoundingClientRect();return b.x>=a.right-1&&b.top+b.height/2>=a.top-1&&b.top+b.height/2<=a.bottom+1}")
        page.evaluate("setTheme('light')")
        page.locator("#au-del").scroll_into_view_if_needed()
        page.wait_for_function("getComputedStyle(document.getElementById('au-del')).color==='rgb(167, 36, 50)'")
        assert page.locator("#profbody .quests-profile-btn").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=e.closest('.quests-profile-card').getBoundingClientRect().right+1")
        if len(sys.argv)>3:
            page.locator("#profbody .pf2").screenshot(path=str(Path(sys.argv[3])/f"night-profile-{width}-light.png"))
            page.locator("#profbody .quests-profile-card").screenshot(path=str(Path(sys.argv[3])/f"night-quests-{width}-light.png"))
        page.evaluate("setTheme('dark')")
        assert page.locator("#profbody .mw-supported-frame").count()==1
        assert page.locator("#mw-support [data-support-act=theme]").get_attribute("aria-pressed")=="false"
        page.locator("#mw-support [data-support-act=theme]").focus();page.keyboard.press("Enter")
        assert page.evaluate("document.documentElement.dataset.supportTheme")== "rose"
        assert page.evaluate("document.activeElement?.dataset.supportAct==='theme'")
        page.locator("#mw-support [data-support-act=theme]").click()
        assert page.evaluate("document.documentElement.dataset.supportTheme") is None
        page.locator("#mw-support [data-support-act=link]").click()
        assert page.locator("#mw-support a").get_attribute("href")=="https://t.me/MeowaveTestBot?start="+"a"*48
        page.locator("#mw-support [data-support-act=credits]").click()
        assert page.locator("#mw-support .mw-support-names li").text_content()=="<Patron & Co>"
        assert page.locator("#mw-support .mw-support-names li *").count()==0
        page.locator("#mw-support [data-support-act=beta]").click()
        assert page.locator("#mw-support [data-support-act=file]").count()==1
        page.locator("#mw-support [data-support-act=file]").click()
        assert "object/sign/closed-beta/" in page.locator("#mw-support a").get_attribute("href")
        assert page.evaluate("supportCalls.some(c=>Array.isArray(c)&&c[1]===60&&c[2].download===true)")
        # Account/eligibility revoked while the card was open: the button is not a gate.
        page.evaluate("window.supportFake.stars=249;window.supportFake.linked=true")
        page.locator("#mw-support [data-support-act=beta]").click()
        assert "not confirm" in page.locator("[data-support-result]").inner_text()
        page.locator("#mw-support [data-support-act=refresh]").click()
        page.wait_for_selector("#mw-support a")
        assert page.locator("#mw-support .mw-support-tier[data-earned=true]").count()==1
        assert page.locator("#mw-support [data-support-act=beta]").count()==0
        assert page.locator("#profbody .mw-support-check, #profbody .mw-supported-frame, #profbody .uname .user-badge-tag").count()==0
        assert page.locator("#mw-support a").get_attribute("href")=="https://t.me/MeowaveTestBot?start=donate"
        # Malformed backend configuration never becomes a navigation target.
        page.evaluate("window.supportFake.bot_username='evil.example/?x='")
        page.locator("#mw-support [data-support-act=refresh]").click()
        page.wait_for_selector('#mw-support .mw-support-actions')
        assert page.locator("#mw-support a").count()==0
        # Older schema: unavailable in this panel only.
        page.evaluate("window.noSchema=true")
        page.locator("#mw-support [data-support-act=refresh]").click()
        page.wait_for_selector('#mw-support [data-support-act=refresh]')
        assert 'still works as usual' in page.locator('.mw-support-content').inner_text()
        page.evaluate("window.noSchema=false;window.supportFake={stars:500,linked:false,bot_username:'MeowaveTestBot'}")
        page.locator("#mw-support [data-support-act=refresh]").click()
        page.wait_for_selector("#mw-support [data-support-act=link]")
        columns=page.locator(".mw-support-tiers").evaluate("(e)=>getComputedStyle(e).gridTemplateColumns.split(' ').length")
        assert columns==(1 if mobile else 2), columns
        if len(sys.argv)>3:
            page.locator("#mw-support").screenshot(path=str(Path(sys.argv[3])/("support-mobile.png" if mobile else "support-desktop.png")))
        assert page.evaluate("document.querySelector('#mw-support').scrollWidth<=document.querySelector('#mw-support').clientWidth+1")
        # A token issued for a previous account cannot surface after an account switch.
        page.evaluate("window.holdLink=true")
        page.locator("#mw-support [data-support-act=link]").click()
        page.wait_for_function("typeof window.resolveLink==='function'")
        page.evaluate("sbUser={id:'next'};window.resolveLink({data:'b'.repeat(48)})")
        assert page.locator("#mw-support a").count()==0
        # Exercise the actual consent UI, including cancellation, publishing and opting out.
        page.evaluate("window.supportFake.stars=1000;sbUser={id:'fixture',email:'me@example.invalid'};go('quests')")
        equip=page.locator("#quest-badges-grid [data-quest-equip=patron]")
        equip.click()
        page.wait_for_selector("#modal[data-open=true]")
        assert "never your amount" in page.locator("#modal-sub").inner_text()
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.id")== "modal-cancel"
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.id")== "modal-ok"
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.id")== "modal-cancel"
        page.keyboard.press("Shift+Tab")
        assert page.evaluate("document.activeElement.id")== "modal-ok"
        page.keyboard.press("Escape")
        page.wait_for_function("document.activeElement?.dataset.questEquip==='patron'")
        assert not page.evaluate("myBadges().includes('patron')")
        equip.click()
        page.locator("#modal-ok").click()
        page.wait_for_function("window.wornWrites.some(row=>row.includes('patron'))")
        assert page.locator("#questbody .b-slot[data-quest-equip=patron]").count()==1
        for mode in ("dark", "light"):
            page.evaluate("theme=>setTheme(theme)",mode)
            patron=page.locator("#questbody .b-slot [data-badge-art=patron]")
            first=page.locator("#questbody .quest-icon [data-badge-art=first_listen]")
            assert patron.evaluate("e=>getComputedStyle(e).filter")==("none" if mode=="dark" else "brightness(0.38)")
            assert first.evaluate("e=>getComputedStyle(e).filter")==("none" if mode=="dark" else "brightness(0) invert(0.14)")
            assert page.locator("#quest-badges-grid .bdgart .mw-badge-art").count()>4
            if len(sys.argv)>3:
                page.locator("#quest-badges-grid").screenshot(path=str(Path(sys.argv[3])/f"unison-quests-{'mobile' if mobile else 'desktop'}-{mode}.png"))
        page.evaluate("setTheme('dark')")
        equip.click()
        page.wait_for_function("window.wornWrites.length>=2&&!window.wornWrites.at(-1).includes('patron')")
        # Public cosmetics need BOTH the visible server grant and an equipped id.
        page.evaluate("window.supportCalls=[]")
        page.evaluate("renderPeopleProfile('friend')")
        assert page.locator("#peoplebody .mw-support-check").get_attribute("aria-label")=="Project supporter, not identity verification"
        assert page.locator("#peoplebody .mw-supported-frame").count()==1
        page.evaluate("setTheme('light')")
        assert page.locator("#peoplebody .pinb .mw-badge-art, #peoplebody .user-badge-tag .mw-badge-art, #peoplebody .mw-support-check .mw-badge-art").count()==3
        assert page.locator("#peoplebody .pinb .mw-badge-art").evaluate("e=>getComputedStyle(e).filter")=="brightness(0) invert(0.14)"
        assert page.locator("#peoplebody .avatar .mw-badge-art").count()==0
        page.evaluate("setTheme('dark')")
        assert page.locator("#peoplebody [data-support-act], #peoplebody .mw-support-total").count()==0
        assert not page.evaluate("supportCalls.includes('support_my_status')")
        page.evaluate("window.publicEarned=[];renderPeopleProfile('friend')")
        assert page.locator("#peoplebody .mw-support-check,#peoplebody .mw-supported-frame,#peoplebody .pinb,#peoplebody .user-badge-tag").count()==0
        page.evaluate("window.publicEarned=['verified_supporter','supporter_plus'];window.publicWorn=[];renderPeopleProfile('friend')")
        assert page.locator("#peoplebody .mw-support-check,#peoplebody .mw-supported-frame").count()==0
        ctx.close()
    browser.close()
    print("Support profile: desktop and Android viewport, Unison dark/light artwork, tiers, linking, stale account, theme, Patron consent, public cosmetics, credits, closed beta and old schema passed.")
