"""Offline inbox acceptance. Run: python tests/messenger-focus-smoke.py dist /path/to/chromium
Only generated profiles and messages in an in-memory adapter; no accounts or network."""
import mimetypes, sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]
UA="Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36"
def serve(r):
    u=urlparse(r.request.url)
    if u.hostname!="meowave.test": return r.abort()
    dest=(ROOT/(u.path.lstrip("/") or "index.html")).resolve()
    if not dest.is_file() or not dest.is_relative_to(ROOT): return r.fulfill(status=404,body="")
    return r.fulfill(path=dest,content_type=mimetypes.guess_type(dest)[0] or "application/octet-stream")

MOCK=r"""() => {
const uid="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", A="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", B="cccccccc-cccc-4ccc-8ccc-cccccccccccc";
window.fixture={uid,A,B,notifications:[],writes:[],messages:[],sequence:3,pending:null};
const f=window.fixture;
f.row=(id,sender,body,read)=>({id,sender,recipient:uid,sent_at:new Date().toISOString(),read_at:read?new Date().toISOString():null,body});
f.messages.push(f.row(1,A,"synthetic unread",false),f.row(2,B,"synthetic read",true));
window.notify=(title,body,opt)=>{f.notifications.push([title,body,opt]);return {}};
sbUser={id:uid}; sbProfile={id:uid,username:"Fixture only"};
// Stub only the test transport. All UI interactions below use the built application.
sb={rpc:async (name,args)=>{
 if(name==="mark_read"){for(const m of f.messages)if(m.sender===args.peer)m.read_at=new Date().toISOString();return {data:true,error:null}}
 if(name!=="dm_threads")return {data:null,error:null};
 if(f.pending){let done=f.pending;f.pending=null;await done()}
 if(sbUser?.id!==uid)return {data:[],error:null};
 return {data:[A,B].map(peer=>{const rows=f.messages.filter(m=>m.sender===peer);return {peer,last_id:rows.at(-1).id,unread:rows.filter(m=>!m.read_at).length}}),error:null};
},from:(table)=>{
 let ids=null,peer=null, single=false,write=null;
 const q=new Proxy({}, {get(_o,k) {
  if(k==="then"){return (resolve,reject)=>{
    let data=[];
    if(table==="messages"&&write){let accepted={...write,id:100+f.writes.length,sent_at:new Date().toISOString()};
      f.writes.push(accepted);return Promise.resolve({data:accepted,error:null}).then(resolve,reject)}
    if(table==="profiles")data=[{id:A,username:"Ada Fixture"},{id:B,username:"Bea Fixture"}].filter(p=>!ids||ids.includes(p.id));
    if(table==="messages")data=sbUser?.id===uid?f.messages.filter(m=>(!ids||ids.includes(m.id))&&(!peer||m.sender===peer)):[];
    return Promise.resolve({data:single?(data[0]??null):data,error:null}).then(resolve,reject);
  }}
  return (...args)=>{if(k==="insert")write=args[0];if(k==="in")ids=args[1];if(k==="or"){const val=String(args[0]);peer=val.includes(A)?A:val.includes(B)?B:null}
    if(k==="single"||k==="maybeSingle")single=true;return q};
 }});return q;
}};
if(window.MWE2E)window.MWE2E.supported=()=>false;
window.mwMessengerAccountChanged(); go("chats");
}"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=["--no-sandbox","--mute-audio"])
    for mobile in (False,True):
        ctx=browser.new_context(viewport={"width":390 if mobile else 1280,"height":844 if mobile else 800},reduced_motion="reduce",service_workers="block",**({"is_mobile":True,"has_touch":True,"user_agent":UA} if mobile else {}))
        ctx.route("**/*",serve); page=ctx.new_page(); page.set_default_timeout(5000); errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto("https://meowave.test/"+("?mobile=1" if mobile else "")); page.wait_for_function("window.MW_LEGACY_READY && window.MWChat")
        for _ in range(5):
            if page.locator("#obnext").is_visible(): page.locator("#obnext").click()
        page.evaluate(MOCK)
        inbox=page.locator("#msgr-list")
        A,B=page.evaluate("[fixture.A,fixture.B]")
        page.wait_for_function("document.querySelectorAll('#msgr-list [data-peer]').length===2")
        page.locator('[data-inbox=unread]').click()
        assert inbox.locator('[data-peer]').count()==1 and inbox.locator('[data-peer]').get_attribute("data-peer")==A
        page.locator('[data-inbox=all]').click()
        search=page.locator("#msgr-q"); search.fill("Bea")
        assert inbox.locator('[data-peer]').count()==1 and inbox.locator('[data-peer]').get_attribute("data-peer")==B
        search.fill("")
        inbox.locator(f'[data-peer="{A}"]').click()
        box=page.locator("#msgr-main .minp");box.fill("private draft, not persisted")
        if mobile:page.locator("#msgr-main [data-mact=back]").click()
        inbox.locator(f'[data-peer="{B}"]').click(); assert box.input_value()==""
        box.fill("second peer draft")
        if mobile:page.locator("#msgr-main [data-mact=back]").click()
        inbox.locator(f'[data-peer="{A}"]').click()
        assert box.input_value()=="private draft, not persisted"
        assert not page.evaluate('JSON.stringify(localStorage).includes("private draft")')
        # Back out through the real mobile back affordance; click settings on desktop+mobile.
        if mobile:page.locator("#msgr-main [data-mact=back]").click()
        assert not page.evaluate("MWChat.showPreview()")
        page.evaluate("fixture.messages.push(fixture.row(fixture.sequence++,fixture.B,'sensitive synthetic content',false))")
        page.evaluate("renderMessenger()")
        page.wait_for_function("fixture.notifications.length>0")
        assert page.evaluate("fixture.notifications.at(-1)[0]")== "Meowave"
        assert "sensitive" not in page.evaluate("fixture.notifications.at(-1)[1]")
        page.locator("#msgr-set").click();sw=page.locator("[data-preview]");sw.click()
        assert sw.get_attribute("aria-checked")=="true" and page.evaluate("MWChat.showPreview()")
        page.keyboard.press("Escape")
        page.evaluate("fixture.messages.push(fixture.row(fixture.sequence++,fixture.B,'visible synthetic opt-in',false))")
        page.evaluate("renderMessenger()")
        assert page.evaluate("fixture.notifications.at(-1).slice(0,2)")==["Bea Fixture","visible synthetic opt-in"]
        # Switch while a thread request is in flight; no old conversation or draft is restored.
        page.evaluate("fixture.pending=()=>new Promise(r=>fixture.resume=r);void renderMessenger()")
        page.wait_for_function("!!fixture.resume")
        page.evaluate("sbUser={id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'};mwMessengerAccountChanged();fixture.resume()")
        page.wait_for_function("!document.querySelector('#msgr-list [data-peer]')")
        assert not page.evaluate("MWChat.showPreview()")
        page.evaluate("sbUser={id:fixture.uid};mwMessengerAccountChanged()")
        inbox.locator(f'[data-peer="{A}"]').click()
        assert box.input_value()==""
        # No writes are made by default in a chat that cannot seal messages.
        # All inserts below are mock acknowledgements, never sent to Supabase.
        box.fill("test against in-memory adapter")
        page.locator("#msgr-main .msend").click()
        page.locator("#modal-cancel").click()
        assert page.evaluate("fixture.writes.length")==0
        page.locator("#msgr-main [data-mretry]").click(); page.locator("#modal-ok").click()
        page.wait_for_function("fixture.writes.length===1")
        assert page.evaluate("fixture.writes[0].recipient") == A
        # Same open conversation only. Closing it clears that consent.
        box.fill("next synthetic message");page.locator("#msgr-main .msend").click()
        page.wait_for_function("fixture.writes.length===2")
        if mobile:page.locator("#msgr-main [data-mact=back]").click()
        inbox.locator(f'[data-peer="{B}"]').click()
        box.fill("other synthetic chat");page.locator("#msgr-main .msend").click()
        page.locator("#modal-cancel").click()
        assert page.evaluate("fixture.writes.length")==2
        assert not errors, errors
        print(("Android viewport" if mobile else "Desktop")+": unread/search filtering, per-thread nonpersisted drafts, anonymous/opt-in notices, logout/account race, explicit plaintext consent/cancel/retry OK")
        ctx.close()
    browser.close()
