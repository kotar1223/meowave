"""Late local metadata from a real APIC file must repaint Next, desktop sidebar
and an open queue without replacing/restarting the already playing silent WAV.
python tests/local-art-late-queue.py dist /path/to/chromium"""
import io,mimetypes,sys,tempfile,subprocess,wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path(sys.argv[1]).resolve();host='late-queue.test'
def serve(route):
    url=urlparse(route.request.url)
    if url.hostname!=host:return route.abort()
    f=(base/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or base not in f.parents:return route.fulfill(status=404,body='')
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
    subprocess.run([sys.executable,str(Path(__file__).with_name('local-art-fixtures.py')),d],check=True)
    b=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    pg=b.new_page(viewport={'width':1366,'height':800},reduced_motion='reduce')
    pg.set_default_timeout(6500);pg.route('**/*',serve);errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
    # Only the asynchronous metadata payload read from this fixture is gated.
    # No app method, image decoder, queue, renderer or transport is replaced.
    pg.add_init_script("""(() => {const old=Blob.prototype.slice;
      Blob.prototype.slice=function(a,z,t){const part=old.call(this,a,z,t);
        if(this instanceof File&&this.name==='Diagnostic - Stripes.mp3'&&a===10){
          const raw=part.arrayBuffer.bind(part);
          part.arrayBuffer=async()=>{if(!window.queueArtReleased)await new Promise(r=>window.releaseQueueArt=()=>{window.queueArtReleased=true;r()});return raw();};
        }return part;};})()""")
    pg.goto('https://'+host+'/?mobile=0');pg.wait_for_selector('html[data-focus-ready=true]',state='attached')
    for _ in range(5):pg.locator('#obnext').click()
    pg.locator('[data-nav=library]').click();buffer=io.BytesIO()
    with wave.open(buffer,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(b'\0'*8000*2*90)
    pg.locator('#libtabs [data-tab=loc]').click()
    with pg.expect_file_chooser() as picker:pg.locator('#pulse-add-files').click()
    picker.value.set_files({'name':'QA - Continuous.wav','mimeType':'audio/wav','buffer':buffer.getvalue()})
    pg.locator('#libbody .row .meta b').first.click();pg.wait_for_function('S.playing && S.current.s==="local"')
    pg.locator('#libtabs [data-tab=loc]').click()
    with pg.expect_file_chooser() as picker:pg.locator('#pulse-add-files').click()
    picker.value.set_files(str(Path(d)/'Diagnostic - Stripes.mp3'))
    tr=pg.locator('#libbody .row').filter(has_text='Stripes')
    tr.locator('.pulse-row-menu').click();pg.locator('.ctx [data-ctx=qnext]').click()
    pg.locator('[data-nav=home]').click();pg.wait_for_function('!!window.releaseQueueArt && queue[0]?.t==="Stripes"')
    pg.wait_for_selector('.focus-side-row');pg.wait_for_function("document.querySelector('#focus-wave-next-row')?.textContent.includes('Stripes')")
    assert pg.locator('.focus-side-row img').count()==0
    pg.locator('.focus-side-open-queue').click();pg.wait_for_selector('#fpq .fpq-row')
    assert not pg.locator('#fpq .fpq-row .fpq-art').first.evaluate("n=>n.style.backgroundImage.includes('blob:')")
    before=pg.evaluate("""() => {window.audioLoads=0;A.audio.addEventListener('loadstart',()=>window.audioLoads++);window.sameAudioEl=A.audio;
       return {time:A.audio.currentTime,src:A.audio.currentSrc,id:S.current.id};}""")
    pg.evaluate('releaseQueueArt()')
    pg.wait_for_function("""() => {const art=mwPresentationArt(queue[0]);return !!art&&art.startsWith('blob:') &&
      document.querySelector('#focus-wave-next-row .art')?.getAttribute('style')?.includes(art) &&
      document.querySelector('.focus-side-row img')?.src===art &&
      document.querySelector('#fpq .fpq-row .fpq-art')?.getAttribute('style')?.includes(art);}""",timeout=6000)
    after=pg.evaluate("""() => ({time:A.audio.currentTime,src:A.audio.currentSrc,id:S.current.id,playing:S.playing,loads:audioLoads,same:sameAudioEl===A.audio,
      ephemeral:!queue[0].art&&!Object.keys(localStorage).some(k=>localStorage.getItem(k)?.includes(mwPresentationArt(queue[0])))})""")
    assert after['same'] and after['playing'] and after['loads']==0 and after['ephemeral'] and after['time']>=before['time'] and after['id']==before['id'] and after['src']==before['src'],(before,after)
    assert not errors,errors;print('Late APIC → actual Next/sidebar/full queue updated in place; same active audio element, zero loadstart, current source/time preserved, no storage copy: PASS')
    b.close()
