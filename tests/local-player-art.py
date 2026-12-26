"""Real large local sleeve vs unchanged gallery thumbnail; original embedded
art + generated silent MP3. Verify late resolve never restarts transport.
python tests/local-player-art.py DIST CHROMIUM
"""
import mimetypes,sys,tempfile,subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='player-cover.test'
def serve(r):
 u=urlparse(r.request.url)
 if u.hostname!=host:return r.abort()
 p=(root/(u.path.lstrip('/') or 'index.html')).resolve()
 if root not in p.parents or not p.is_file():return r.fulfill(status=404,body='')
 return r.fulfill(path=p,content_type=mimetypes.guess_type(str(p))[0] or 'application/octet-stream')
def lengthen(src,out):
 raw=src.read_bytes();assert raw[:3]==b'ID3';n=0
 for b in raw[6:10]:n=n*128+b
 silence=subprocess.check_output(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','45','-c:a','libmp3lame','-b:a','32k','-id3v2_version','0','-f','mp3','pipe:1'])
 out.write_bytes(raw[:10+n]+silence)
with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
 folder=Path(d);subprocess.run([sys.executable,str(Path(__file__).with_name('local-art-fixtures.py')),d],check=True)
 a=folder/'QA - Current cover.mp3';b=folder/'QA - Next cover.mp3';lengthen(folder/'Diagnostic - Stripes.mp3',a);lengthen(folder/'v24.mp3',b)
 browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required']);p=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce')
 p.route('**/*',serve);p.set_default_timeout(8000);errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
 # Gate only the second bounded metadata read for the first original File;
 # the existing 160px gallery decode completes normally, then the active
 # player requests the second large presentation. Do not mock the decoder.
 p.add_init_script("""(()=>{const old=Blob.prototype.slice;let count=0;
  Blob.prototype.slice=function(a,z,t){const part=old.call(this,a,z,t);if(this instanceof File&&this.name==='QA - Current cover.mp3'&&a===10&&++count===2){
    const read=part.arrayBuffer.bind(part);part.arrayBuffer=async()=>{if(!window.playerArtReleased)await new Promise(r=>window.releasePlayerArt=()=>{window.playerArtReleased=true;r()});return read()};
  }return part};})()""")
 p.goto('https://'+host+'/?mobile=1');p.wait_for_selector('html[data-focus-ready=true]',state='attached')
 for _ in range(5):p.locator('#obnext').click()
 p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
 with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
 picker.value.set_files([str(a),str(b)]);p.wait_for_function("TRACKS.filter(t=>t.s==='local').length===2 && TRACKS.filter(t=>t.s==='local').every(t=>MWLocalArt.get(t)?.startsWith('blob:'))")
 p.locator('#libbody .row').filter(has_text='Current cover').locator('.meta b').click();p.wait_for_function('S.current.t==="Current cover"&&S.playing&&A.audio.currentTime>.1')
 p.locator('#np-open').click();p.wait_for_selector('#fp[data-open=true]');p.wait_for_function('!!window.releasePlayerArt')
 thumb=p.evaluate('mwPresentationArt(S.current)');assert thumb.startswith('blob:')
 p.wait_for_function("u=>document.querySelector('#fpx-cover .fpx-img:last-child')?.style.backgroundImage.includes(u)",arg=thumb)
 before=p.evaluate("""()=>{window.playerArtLoads=0;window.originalElement=A.audio;A.audio.addEventListener('loadstart',()=>playerArtLoads++);return {src:A.audio.currentSrc,id:S.current.id,pos:A.audio.currentTime};}""")
 p.evaluate('releasePlayerArt()')
 p.wait_for_function("u=>{const high=mwPlayerArt(S.current);return high!==u&&high.startsWith('blob:')&&document.querySelector('#fpx-cover .fpx-img:last-child')?.style.backgroundImage.includes(high)}",arg=thumb)
 high=p.evaluate('mwPlayerArt(S.current)');assert high!=thumb
 dims=p.evaluate("""async urls=>await Promise.all(urls.map(async u=>{const im=new Image();im.src=u;await im.decode();return [im.width,im.height,(await fetch(u)).blob().then(x=>x.size)]}).map(async x=>{const a=await x;a[2]=await a[2];return a}))""",[thumb,high]);assert dims[0][:2]==[160,96] and dims[1][:2]==[320,192] and dims[1][2]<=128*1024,dims
 after=p.evaluate("""()=>({src:A.audio.currentSrc,id:S.current.id,pos:A.audio.currentTime,loads:playerArtLoads,same:A.audio===originalElement,playing:S.playing,stored:Object.keys(localStorage).some(k=>localStorage.getItem(k)?.includes(mwPlayerArt(S.current)))})""")
 assert after['src']==before['src'] and after['id']==before['id'] and after['pos']>=before['pos'] and after['loads']==0 and after['same'] and after['playing'] and not after['stored'],(before,after)
 p.locator('#fpclose').click();p.wait_for_function("document.querySelector('#fp').dataset.open!=='true'")
 p.wait_for_function('u=>mwPlayerArt(S.current)===u',arg=thumb)
 revoked=p.evaluate("""async u=>{const im=new Image();im.src=u;try{await im.decode();return false}catch{return true}}""",high);assert revoked and not errs,errs
 print('Actual local Full Player sleeve 320×192 from original validated cover, gallery unchanged 160×96, byte cap, late visible update no audio restart/no persistence, close revoked: PASS',flush=True)
 browser.close()
