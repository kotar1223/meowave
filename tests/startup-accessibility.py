"""Offline first-run keyboard and local-only empty-state checks.
Usage: python tests/startup-accessibility.py dist /path/to/chromium
No credentials, outbound provider calls or protected music are used.
"""
import io,mimetypes,sys,wave,os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='startup-fixture.test'
def serve(r):
 u=urlparse(r.request.url)
 if u.hostname!=host:return r.abort()
 f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
 if not f.is_file() or not f.is_relative_to(root):return r.fulfill(status=404,body='')
 return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def shot(p,label):
 d=os.environ.get('MW_STARTUP_SHOTS')
 if d:
  Path(d).mkdir(parents=True,exist_ok=True);p.screenshot(path=str(Path(d)/(label+'.png')))
def next_step(p,n):
 p.locator('#obnext').focus();p.keyboard.press('Enter');p.wait_for_function('n=>document.querySelector("#ob").dataset.step===String(n)&&document.activeElement?.id==="ob-title-"+n',arg=n)
def all_tabs_inside(p):
 for key in ['Tab']*9+['Shift+Tab']*9:
  p.keyboard.press(key);assert p.evaluate('document.activeElement?.closest("#ob")!==null && !document.activeElement.closest("[inert]")'),p.evaluate('document.activeElement.outerHTML')
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
 for w,h,mob in [(320,640,True),(390,844,True),(1366,800,False)]:
  for theme in ['dark','light']:
   p=browser.new_page(viewport={'width':w,'height':h},is_mobile=mob,has_touch=mob,locale='ru-RU' if theme=='dark' else 'en-US',reduced_motion='reduce',color_scheme=theme,service_workers='block');p.route('**/*',serve);errors=[];p.on('pageerror',lambda e: errors.append(str(e)));p.goto(f'https://{host}/?mobile={int(mob)}');p.wait_for_function("window.MW_LEGACY_READY&&document.documentElement.dataset.focusReady==='true'&&document.querySelector('#splash').hidden")
   assert p.evaluate('document.querySelector("#app").inert&&document.activeElement.id==="ob-title-0"')
   all_tabs_inside(p)
   current=p.evaluate('LANG');other='en' if current=='ru' else 'ru'
   p.locator('#oblang [aria-checked=true]').focus();p.keyboard.press('ArrowRight');assert p.evaluate('LANG')==other and p.locator(f'#oblang [data-v={other}]').evaluate('e=>e===document.activeElement')
   p.keyboard.press('ArrowLeft');assert p.evaluate('LANG')==current and p.locator(f'#oblang [data-v={current}]').evaluate('e=>e===document.activeElement')
   p.locator('#oblang [data-v='+other+']').focus();p.keyboard.press('Enter');assert p.evaluate('LANG')==other and p.locator('#oblang [aria-checked=true]').evaluate('e=>e===document.activeElement')
   p.keyboard.press('ArrowRight');assert p.evaluate('LANG')==current
   p.locator('#obnext').focus();before=p.evaluate('S.view');p.keyboard.press('Control+f');assert p.evaluate('S.view')==before and p.locator('#obnext').evaluate('e=>e===document.activeElement')
   next_step(p,1);p.locator('#obtheme [aria-checked=true]').focus();p.keyboard.press('Home');assert p.evaluate('S.theme')=='dark';p.keyboard.press('ArrowRight');assert p.evaluate('S.theme')=='light'
   p.locator(f'#obtheme [data-v={theme}]').click();assert p.locator(f'#obtheme [data-v={theme}]').get_attribute('aria-checked')=='true';assert p.evaluate('document.documentElement.dataset.theme')==theme
   tiles=p.locator('#obtheme').evaluate('''n=>{let b=n.getBoundingClientRect();return [...n.querySelectorAll('button')].map(e=>{let r=e.getBoundingClientRect();return [r.left-b.left,b.right-r.right,e.scrollWidth-e.clientWidth]})}''');assert all(min(x[:2])>=-1 and x[2]<=1 for x in tiles),tiles
   shot(p,f'{w}-{theme}-themes');next_step(p,2)
   assert 'файлами' in p.locator('#obnext-l').inner_text() or 'files' in p.locator('#obnext-l').inner_text()
   assert p.locator('#obsvc .ob-svc-meta small').evaluate_all('es=>es.every(e=>e.scrollWidth<=e.clientWidth+1)')
   shot(p,f'{w}-{theme}-sources');next_step(p,3)
   assert 'без аккаунта' in p.locator('#obnext-l').inner_text() or 'without an account' in p.locator('#obnext-l').inner_text();all_tabs_inside(p)
   shot(p,f'{w}-{theme}-guest');next_step(p,4);p.locator('#obnext').focus();p.keyboard.press('Enter');p.wait_for_selector('#ob',state='hidden');p.wait_for_function('!document.querySelector("#app").inert&&document.activeElement.id==="hero-t"')
   assert p.evaluate('JSON.parse(localStorage.getItem("meowave")).ob===true');shot(p,f'{w}-{theme}-home')
   # Reload immediately after finishing, no hidden app focus or forced account.
   p.reload();p.wait_for_function('window.MW_LEGACY_READY&&document.querySelector("#splash").hidden&&document.querySelector("#ob").hidden&&!document.querySelector("#app").inert')
   if mob:
    cta=p.locator('#hero-local-empty');assert cta.is_visible();rect=cta.bounding_box();assert rect and rect['width']<=w and rect['height']>=43.5,rect
    # Verify existing local picker with a tiny silent, original test audio.
    sound=io.BytesIO()
    with wave.open(sound,'wb') as f:f.setparams((1,2,8000,0,'NONE',''));f.writeframes(b'\0'*16000)
    with p.expect_file_chooser() as picker:cta.click()
    picker.value.set_files({'name':'Startup - Silent Fixture.wav','mimeType':'audio/wav','buffer':sound.getvalue()})
    p.wait_for_function('TRACKS.some(t=>t.s==="local"&&t.t==="Silent Fixture")');assert p.locator('#v-library').is_visible();p.locator('[data-nav=home]').click();assert cta.is_hidden()
   assert not errors,errors
   print(f'{w} {theme}: focus trap and language, shortcuts, theme fit, guest, immediate reload, local files: PASS',flush=True);p.close()
 browser.close()
