"""Offline window-state test. Build dist first. Set MEOWAVE_CHROMIUM if needed."""
from pathlib import Path
import mimetypes,os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path('dist').resolve()
def handle(route):
 u=urlparse(route.request.url)
 if u.hostname!='meowave.test': return route.abort()
 resource=(base / (u.path.lstrip('/') or 'index.html')).resolve()
 if not resource.is_relative_to(base): return route.abort()
 if not resource.is_file(): return route.fulfill(status=404,body='Not found')
 return route.fulfill(path=resource,content_type=mimetypes.guess_type(str(resource))[0] or 'application/octet-stream')

fixture="""() => {
 localStorage.setItem('meowave',JSON.stringify({ob:true,lite:true}));
 Object.defineProperty(navigator,'platform',{get:()=> 'Linux x86_64'});
 let win=window.native={width:917,height:690,x:126,y:78,minW:360,minH:520,fs:false,pin:false,log:[],reject:false};
 class Point{constructor(x,y){this.x=x;this.y=y}}
 class Size{constructor(width,height){this.width=width;this.height=height}}
 const record=(k,...args)=>win.log.push([k,...args]);
 const w={
  scaleFactor: async()=>1,outerPosition:async()=>new Point(win.x,win.y),innerSize:async()=>new Size(win.width,win.height),
  isFullscreen:async()=>win.fs, isMaximized:async()=>false,
  setAlwaysOnTop:async v=>{record('pin',v);win.pin=v},
  setPosition: async p=>{record('position',p.x,p.y);Object.assign(win,p)},
  setMinSize:async p=>{record('min',p.width,p.height);win.minW=p.width;win.minH=p.height},
  setSize:async p=>{record('size',p.width,p.height);Object.assign(win,p)},
  setFullscreen:async v=>{
   record('fs',v);
   if(v&&(win.minW!==360||win.minH!==520||win.pin))throw Error('fullscreen asked before normal window constraints');
   if(v&&win.reject)throw Error('mock compositor rejected');
   setTimeout(()=>{win.fs=v;dispatchEvent(new Event('resize'))},90)
  }
 };
 window.__TAURI__={dpi:{LogicalSize:Size,PhysicalPosition:Point},window:{
  getCurrentWindow:()=>w,currentMonitor:async()=>({position:{x:0,y:0},size:{width:1366,height:840},scaleFactor:1,workArea:{position:{x:0,y:0},size:{width:1366,height:800}}})
 },core:{invoke:async(cmd)=>cmd==='list_connected_services'?[]:cmd==='other_fullscreen'?false:null},
 event:{listen:async()=>()=>{}}}
}"""
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=os.environ.get('MEOWAVE_CHROMIUM'),headless=True,args=['--no-sandbox','--disable-gpu','--mute-audio'])
 c=br.new_context(viewport={'width':1366,'height':840},reduced_motion='reduce',service_workers='block')
 c.add_init_script('('+fixture+')()');c.route('**/*',handle)
 p=c.new_page();p.on('pageerror',lambda e: print(e));p.goto('https://meowave.test/')
 p.wait_for_function('window.MW_LEGACY_READY && window.MW3')
 m=p.locator('#minibtn'); m.click()
 p.wait_for_function("document.documentElement.dataset.mini==='on'")
 fs=p.locator('#mini [data-mini=fullscreen]')
 assert fs.get_attribute('aria-label')=='На весь экран (F11)'
 initial=p.evaluate("()=>[native.width,native.height,native.x,native.y,native.pin]")
 assert initial[:2]==[420,196]
 fs.click()
 p.wait_for_function("native.fs && document.documentElement.dataset.fullscreen==='true' && document.querySelector('#fp').dataset.open==='true'")
 logs=p.evaluate('native.log')
 assert logs.index(['min',360,520])<logs.index(['size',917,690])<logs.index(['fs',True])
 p.keyboard.press('Escape')
 p.wait_for_function("!native.fs && document.documentElement.dataset.mini==='on' && document.querySelector('#fp').dataset.open==='false'")
 assert p.evaluate("()=>[native.width,native.height,native.x,native.y,native.pin]")==initial
 assert p.evaluate("document.activeElement.dataset.mini")=='fullscreen'
 p.keyboard.press('F11')
 p.wait_for_function("native.fs && document.querySelector('#fp').dataset.open==='true'")
 p.evaluate("()=>{native.fs=false;dispatchEvent(new Event('resize'))}")
 p.wait_for_function("!native.fs && document.documentElement.dataset.mini==='on'")
 p.evaluate("native.reject=true")
 fs.click()
 p.wait_for_function("native.log.filter(x=>x[0]==='fs'&&x[1]).length===3 && document.documentElement.dataset.mini==='on'")
 p.locator('#mini [data-mini=exit]').click()
 p.wait_for_function("!document.documentElement.dataset.mini && native.width===917 && native.height===690 && !native.fs && !native.pin")
 assert p.evaluate('()=>[native.x,native.y]')==[126,78]
 print('Linux window mock OK: Restore constraints before fullscreen; Escape and compositor exit restore mini; refusal recovers; normal Expand restores original geometry/pin; keyboard F11 works')
