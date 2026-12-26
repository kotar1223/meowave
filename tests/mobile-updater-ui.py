"""Android-shaped browser mock of local Tauri IPC; no update network/install.
Actual About screen and settings language controls. python ... DIST CHROMIUM
"""
import json,mimetypes,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='mobile-upd.test';sha='1234567890abcdef1234567890abcdef12345678'
ua='Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36'

def serve(r,marker):
    u=urlparse(r.request.url)
    if u.hostname!=host:return r.abort()
    rel=u.path.lstrip('/') or 'index.html'
    if rel=='build-info.js' and marker is not None:return r.fulfill(body='window.MWBuildInfo=Object.freeze('+json.dumps(marker)+');',content_type='text/javascript')
    p=(root/rel).resolve()
    if root not in p.parents or not p.is_file():return r.fulfill(status=404,body='')
    return r.fulfill(path=p,content_type=mimetypes.guess_type(str(p))[0] or 'application/octet-stream')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    for kind in ('preview','native-qa','source','invalid'):
        marker=None if kind=='source' else {'kind':kind if kind!='invalid' else 'preview','commit':sha if kind!='invalid' else 'broken','branch':'focus-next','packageId':'com.example.meowave.preview'}
        ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,user_agent=ua,locale='ru-RU',service_workers='block',reduced_motion='reduce')
        ctx.route('**/*',lambda r:serve(r,marker))
        p=ctx.new_page();p.set_default_timeout(6500);p.add_init_script("""if(!localStorage.getItem('meowave'))localStorage.setItem('meowave',JSON.stringify({ob:true}));window.fixtureCalls=[];window.__TAURI__={core:{invoke:async(cmd,q)=>{fixtureCalls.push(cmd);if(cmd==='app_version')return {version:'3.4.0',label:'Beta 3.4',source:false};if(cmd==='stream_info')return {port:18921};if(cmd==='audio_caps')return {ok:false};if(cmd==='list_connected_services')return [];return null}},event:{listen:async()=>()=>{}}};""")
        p.goto('https://'+host+'/');p.wait_for_selector('html[data-focus-ready=true]',state='attached');assert p.locator('html').get_attribute('lang')=='ru'
        p.locator('#focus-top-settings').click();p.locator('#settabs [data-stab=about]').click()
        p.wait_for_function("document.querySelector('#appver').textContent!=='—'")
        v=p.locator('#appver').inner_text();assert p.locator('#upd-btn').is_disabled()
        assert 'Проверка обновлений не выполняется' in p.locator('#upd-state').inner_text()
        if kind in ('preview','native-qa'):
            assert ('Focus Preview' if kind=='preview' else 'Native QA') in v and sha[:8] in v and 'focus-next' in v,v
        else:assert 'Beta 3.4' in v and 'focus-next' not in v,v
        p.evaluate('mwUpdate.check(true)');p.wait_for_timeout(4500)
        assert p.evaluate('!fixtureCalls.some(c=>c==="update_check"||c==="update_install"||c==="update_pull")')
        p.locator('#settabs [data-stab=look]').click();p.locator('#lang [data-v=en]').click();p.locator('#settabs [data-stab=about]').click()
        assert 'Update checks are not performed' in p.locator('#upd-state').inner_text() and p.locator('#upd-btn').is_disabled()
        p.wait_for_function("JSON.parse(localStorage.getItem('meowave')||'{}').lang==='en'");p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached');assert p.locator('html').get_attribute('lang')=='en', 'Saved explicit language must override Russian system locale'
        print(kind,'actual build identity, localized manual update, zero native check/install/pull IPC, saved language: PASS');ctx.close()
    browser.close()
