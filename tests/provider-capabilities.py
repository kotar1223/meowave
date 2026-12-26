"""Offline account capabilities through real settings UI. Native bridge is
mocked; external requests blocked; no account or credential is accessed.
Usage: python tests/provider-capabilities.py DIST CHROMIUM
"""
from pathlib import Path
import mimetypes,sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='provider-capabilities.test'
def route(r):
    url=urlparse(r.request.url)
    if url.hostname!=host:return r.abort()
    f=(root/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or root not in f.parents:return r.fulfill(status=404,body='')
    return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
fixture="""()=>{
 localStorage.setItem('meowave',JSON.stringify({ob:true,lite:true}));
 window.calls=[];window.mockLogin={status:'idle'};window.mockLegacy=false;
 window.__TAURI__={core:{invoke:async(cmd,q)=>{
   calls.push([cmd,q]);
   if(cmd==='stream_info')return {port:18921};
   if(cmd==='private_download_dir')return '/fixture/Downloads';
   if(cmd==='list_connected_services')return [];
   if(cmd==='spotify_get_client_id')return 'synthetic-public-identifier';
   if(cmd==='spotify_login'){mockLogin={status:'pending'};return null}
   if(cmd==='spotify_login_status')return mockLogin;
   if(cmd==='spotify_me')return mockLogin.account||null;
   if(cmd==='acc_status')return {connected:mockLegacy&&q.service==='ytm'};
   return null;
 }},event:{listen:async()=>()=>{}}}
}"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--disable-background-networking'])
    for w,h,mobile,lang in [(320,640,True,'ru'),(390,844,True,'en'),(1366,800,False,'en')]:
        c=browser.new_context(service_workers='block',viewport={'width':w,'height':h},
          has_touch=mobile,is_mobile=mobile,locale=lang+'-'+lang.upper(),reduced_motion='reduce')
        c.route('**/*',route);p=c.new_page();p.add_init_script('('+fixture+')()');errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
        p.goto('https://'+host+'/?mobile='+str(int(mobile)))
        p.wait_for_function('window.MW_LEGACY_READY && typeof S!=="undefined"')
        p.evaluate("lang=>{LANG=lang;document.documentElement.lang=lang;applyI18n();openSettings('acc')}",lang)
        p.wait_for_selector('#accounts [data-acc-card=ytm]')
        ytm=p.locator('[data-acc-card=ytm]')
        assert ytm.get_attribute('data-on')=='false'
        assert ytm.get_attribute('data-legacy')=='false'
        assert ytm.locator('input').count()==0
        assert p.locator('[data-accpaste]').count()==0
        for service in ('ytm','sc','dz','ym'):
            card=p.locator('[data-acc-card='+service+']')
            assert card.locator('[data-accin]').inner_text()==('Открыть сайт' if lang=='ru' else 'Open website')
            assert card.locator('.acc-capabilities').count()==1
            assert ('не подтверждено' if lang=='ru' else 'No verified official playback') in card.locator('.acc-capabilities').inner_text()
        guide=ytm.locator('[data-google-import-guide]')
        guide.locator('summary').click()
        assert guide.get_attribute('open') is not None
        assert 'Google Identity Services' in guide.inner_text() and 'PKCE' in guide.inner_text() and 'YouTube Data API' in guide.inner_text()
        assert ('пока не реализован' if lang=='ru' else 'not implemented yet') in guide.inner_text()
        assert ytm.locator('input').count()==0
        # The guide is only information and remains expanded on a repaint.
        assert not p.evaluate("calls.some(([cmd])=>cmd==='acc_login_browser'||cmd==='spotify_login')")
        p.evaluate('renderAccounts()');assert guide.get_attribute('open') is not None
        ytm.locator('[data-accin=ytm]').click()
        p.wait_for_function("calls.some(([cmd,q])=>cmd==='acc_login_browser'&&q.service==='ytm')")
        assert ytm.get_attribute('data-on')=='false'
        assert not ytm.locator('[data-accout]').count()
        # Even a stored legacy connection must not be presented as an
        # official connected account. This is a mock, not a real profile.
        p.evaluate("()=>{mockLegacy=true;return accRefresh('ytm')}")
        assert ytm.get_attribute('data-on')=='false' and ytm.get_attribute('data-legacy')=='true'
        assert ('не подтверждено как официальное' if lang=='ru' else 'not verified as official') in ytm.inner_text()
        assert ytm.locator('[data-accout]').count()==1
        # Real official Spotify login UI unchanged; bridge returns synthetic
        # Pending then Connected response. No outbound OAuth request.
        sp=p.locator('[data-acc-card=sp]')
        sp.locator('[data-accin=sp]').click()
        p.wait_for_function("calls.some(([cmd])=>cmd==='spotify_login')")
        p.wait_for_selector('[data-accin=sp][aria-busy=true]')
        assert sp.get_attribute('data-on')=='false'
        p.evaluate("()=>{mockLogin={status:'connected',account:{id:'fixture',name:'Fixture Account'}};document.dispatchEvent(new Event('visibilitychange'))}")
        p.wait_for_selector('[data-acc-card=sp][data-on=true]')
        assert 'Fixture Account' in sp.inner_text()
        assert sp.locator('[data-accimp=sp]').count()==1
        assert not p.evaluate("calls.some(([cmd])=>['acc_login','acc_paste','ym_login_window','ym_login_start','download_track','stream_url','acc_tracks','acc_lists'].includes(cmd))")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        assert not errs,errs
        print(f'{w}x{h} {lang}: truthful capabilities, info-only Google guide, website-only and legacy status, official Spotify mocked consent and no private access PASS',flush=True)
        c.close()
    browser.close()
