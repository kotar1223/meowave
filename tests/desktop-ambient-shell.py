"""Shared desktop chrome/popup tint + real settings transition.
Original synthetic embedded art and wallpaper; all external requests denied.
Usage: python tests/desktop-ambient-shell.py DIST CHROMIUM [SHOT_DIR].
Chromium DPR/desktop-shell-shaped UI, not installed Linux Tauri.
"""
import io,mimetypes,subprocess,sys
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]; HOST='ambient-shell.test'
OUT=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if OUT:OUT.mkdir(parents=True,exist_ok=True)
def route(r):
 u=urlparse(r.request.url)
 if u.hostname!=HOST:return r.abort()
 f=(ROOT/(u.path.lstrip('/') or 'index.html')).resolve()
 if ROOT not in f.parents or not f.is_file():return r.fulfill(status=404,body='')
 r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def art(colors,w=440,h=440):
 im=Image.new('RGB',(w,h),colors[0]);d=ImageDraw.Draw(im)
 d.rectangle((0,0,w*.45,h*.9),fill=colors[1]);d.ellipse((w*.38,h*.1,w*.99,h*.75),fill=colors[2]);d.polygon([(w*.2,h*.2),(w*.95,h*.8),(w*.15,h*.95)],fill=colors[3])
 b=io.BytesIO();im.save(b,'PNG');return b.getvalue()
def syncsafe(n):return bytes((n>>21&127,n>>14&127,n>>7&127,n&127))
def music():
 base=subprocess.check_output(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','anullsrc=r=44100:cl=mono','-t','80','-c:a','libmp3lame','-b:a','32k','-id3v2_version','0','-f','mp3','-'])
 result=[]
 for label,colors in [('Ruby',['#fff5ee','#ff4660','#ff9eaa','#f9dcf9']),('Mint',['#f6fff1','#00db77','#9fffcb','#ddfac5'])]:
  png=art(colors);pic=b'\0image/png\0\x03\0'+png
  frame=b'APIC'+len(pic).to_bytes(4,'big')+b'\0\0'+pic
  tag=b'ID3\x03\x00\x00'+syncsafe(len(frame))+frame
  result.append({'name':'QA - '+label+'.mp3','mimeType':'audio/mpeg','buffer':tag+base})
 return result
FILES=music()
def shot(p,name):
 if OUT:
  try:p.locator('#toasts .toast').first.wait_for(state='hidden',timeout=6500)
  except Exception:pass
  p.screenshot(path=str(OUT/(name+'.png')))
def css(p,sel,prop):return p.locator(sel).first.evaluate("(e,prop)=>getComputedStyle(e)[prop]",prop)
def rgb(p,sel):return css(p,sel,'backgroundColor')
def panel(p):
 if p.locator('#app').get_attribute('data-focus-panel')=='closed':p.locator('#focus-side-toggle').click()
def palette(p,require_cover=True):
 chrome=rgb(p,'.titlebar')
 assert chrome==rgb(p,'#app>footer.bar')==rgb(p,'#rail'),(chrome,rgb(p,'#app>footer.bar'),rgb(p,'#rail'))
 assert chrome==rgb(p,'#focus-desktop-aside'),(chrome,rgb(p,'#focus-desktop-aside'))
 assert rgb(p,'#app>.main').startswith('rgba('),rgb(p,'#app>.main')
 if require_cover:
  assert p.locator('html').get_attribute('data-coverbg')=='on'
  assert p.evaluate("!!document.querySelector('#artbg i[data-on=true]')"),"album layer lost"
 return chrome
def open_settings(p,animate=True):
 p.locator('#focus-more-settings').click();box=p.locator('#v-settings.setov-box')
 if animate:
  p.wait_for_function("""()=>{let e=document.querySelector('#v-settings');return e.getAnimations().some(a=>a.playState==='running')&&parseFloat(getComputedStyle(e).opacity)<.999}""",timeout=1700)
  assert box.evaluate("e=>getComputedStyle(e).transitionDuration") in ('0.18s, 0.18s','0.18s')
  p.wait_for_function("getComputedStyle(document.getElementById('v-settings')).opacity==='1'")
 else:
  p.wait_for_function("getComputedStyle(document.getElementById('v-settings')).opacity==='1'")
  assert box.evaluate("e=>!e.getAnimations().some(a=>a.playState==='running')")
 assert p.locator('#setov').get_attribute('data-open')=='true'
 assert rgb(p,'#setov #v-settings')==rgb(p,'.titlebar'),(rgb(p,'#setov #v-settings'),rgb(p,'.titlebar'))
def close_settings(p,animate=True):
 p.locator('#setov-close').click()
 if animate:
  assert p.locator('#setov').evaluate('e=>!e.hidden&&e.inert')
  p.wait_for_function("""()=>document.getElementById('v-settings').getAnimations().some(a=>a.playState==='running')""",timeout=1500)
 p.wait_for_selector('#setov',state='hidden')
 assert p.evaluate("document.activeElement?.id==='focus-more-settings'"),p.evaluate("document.activeElement?.id")
def run(browser,w,h,scale,custom=False):
 ctx=browser.new_context(viewport={'width':round(w/scale),'height':round(h/scale)},device_scale_factor=scale,
    locale='en',service_workers='block',reduced_motion='no-preference')
 ctx.route('**/*',route);ctx.route_web_socket('**/*',lambda ws:ws.close())
 p=ctx.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
 p.add_init_script("""window.__TAURI_INTERNALS__={};if(!localStorage.getItem('meowave'))localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'en',theme:'dark'}));""")
 p.goto('https://'+HOST+'/');p.wait_for_selector('#app.ready');p.wait_for_selector('html[data-focus-ready=true]',state='attached')
 p.wait_for_function("document.documentElement.style.getPropertyValue('--focus-chrome')")
 open_settings(p);p.locator('#settabs [data-stab=look]').click()
 cb=p.locator('#cbg')
 if cb.get_attribute('aria-pressed')!='true':cb.click()
 slider=p.locator('#cbg-k');slider.scroll_into_view_if_needed();slider.focus();p.keyboard.press('End')
 assert slider.input_value()=='100';close_settings(p)
 p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
 with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
 picker.value.set_files(FILES)
 p.wait_for_function("TRACKS.filter(t=>window.MWLocalArt?.get(t)).length>=2")
 p.locator('#libbody .row .meta b').filter(has_text='Ruby').first.click()
 p.wait_for_function("S.current?.t?.includes('Ruby')&&document.documentElement.style.getPropertyValue('--focus-cover-a')?.startsWith('rgb')&&document.querySelector('#artbg i[data-on=true]')")
 panel(p);p.wait_for_timeout(200)
 ruby=palette(p);shot(p,f'{w}-{h}-{scale}-ruby')
 if p.locator('#app').get_attribute('data-focus-panel')=='overlay':p.locator('#focus-side-toggle').click()
 p.locator('#libbody .row .meta b').filter(has_text='Mint').first.click()
 p.wait_for_function("S.current?.t?.includes('Mint')");p.wait_for_function("(old)=>getComputedStyle(document.querySelector('.titlebar')).backgroundColor!==old",arg=ruby)
 panel(p);mint=palette(p);shot(p,f'{w}-{h}-{scale}-mint');assert ruby!=mint
 assert not p.evaluate("localStorage.getItem('mw.lastArt')?.startsWith('blob:')"),"ephemeral local art persisted"
 open_settings(p);p.locator('#settabs [data-stab=look]').click();p.locator('#theme [data-v=light]').click()
 p.wait_for_function("document.documentElement.dataset.theme==='light'");p.wait_for_timeout(180)
 assert rgb(p,'#v-settings')==rgb(p,'.titlebar');close_settings(p);panel(p)
 light=palette(p);assert light!=mint;shot(p,f'{w}-{h}-{scale}-light')
 if custom:
  open_settings(p);p.locator('#settabs [data-stab=look]').click();p.locator('#theme [data-v=dark]').click()
  # Existing visual designer's actual palette application (no CSS injection).
  p.evaluate("MWCZ.set({a:{},d:{bg:'#17334f',text:'#f5edda',mute:'#c2c0da'},l:{}})")
  p.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()==='#17334f'")
  p.wait_for_timeout(200);custom_chrome=rgb(p,'.titlebar');assert custom_chrome!=mint
  assert rgb(p,'#v-settings')==custom_chrome
  if p.locator('#wall-app').get_attribute('aria-pressed')!='true':p.locator('#wall-app').click()
  wallpaper=art(['#eea5f8','#481787','#dc28ad','#ffaadd'],900,600)
  with p.expect_file_chooser() as picker:p.locator('#wall-app-pick').click()
  picker.value.set_files({'name':'QA - wallpaper.png','mimeType':'image/png','buffer':wallpaper})
  p.wait_for_function("document.documentElement.hasAttribute('data-wall') && document.querySelector('.app-wall img')?.complete")
  p.wait_for_function("(old)=>getComputedStyle(document.querySelector('.titlebar')).backgroundColor!==old",arg=custom_chrome)
  close_settings(p);panel(p);wall=palette(p,False);shot(p,f'{w}-{h}-{scale}-custom-wallpaper')
  assert wall!=custom_chrome and p.locator('.app-wall img').is_visible()
  open_settings(p);p.locator('#settabs [data-stab=look]').click();p.locator('#lite').click()
  p.wait_for_function("document.documentElement.hasAttribute('data-lite')")
  close_settings(p,False);open_settings(p,False)
  p.locator('#lite').click();p.wait_for_function("!document.documentElement.hasAttribute('data-lite')")
  close_settings(p)
  p.emulate_media(reduced_motion='reduce');open_settings(p,False);close_settings(p,False)
 assert not errors,errors
 print(f'{w}x{h}@{scale:g}: real album tint {ruby} → {mint}; shared chrome/light {light}; settings 180ms and focus PASS'+('; custom/wallpaper/lite/reduced PASS' if custom else ''),flush=True)
 ctx.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
 for w,h,scale,custom in [(800,500,1,False),(1280,720,1,False),(1920,1080,1,True),(800,500,1.25,False)]:run(b,w,h,scale,custom)
 b.close()
