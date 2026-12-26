"""Real mobile player/editor navigation and storage. Synthetic WAV/text only.
python tests/local-editor-smoke.py dist /path/to/chromium"""
import io,mimetypes,sys,wave,os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path(sys.argv[1]).resolve();host='local-editor.test'
def serve(route):
    url=urlparse(route.request.url)
    if url.hostname!=host:return route.abort()
    f=(base/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or base not in f.parents:return route.fulfill(status=404,body='')
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    pg=browser.new_page(viewport={'width':int(os.environ.get('MW_PHONE_WIDTH','390')),'height':int(os.environ.get('MW_PHONE_HEIGHT','844'))});pg.set_default_timeout(6000);pg.route('**/*',serve)
    errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
    pg.goto('https://'+host+'/?mobile=1');pg.wait_for_selector('html[data-focus-ready=true]',state='attached')
    for _ in range(5):pg.locator('#obnext').click()
    pg.locator('[data-nav=library]').click()
    buff=io.BytesIO()
    with wave.open(buff,"wb") as w:
        w.setparams((1,2,8000,0,"NONE","")); w.writeframes(b"\0"*8000*2*20)
    pg.locator('#libtabs [data-tab=loc]').click()
    with pg.expect_file_chooser() as picker:pg.locator('#pulse-add-files').click()
    picker.value.set_files({'name':'QA - Local sample.wav','mimeType':'audio/wav','buffer':buff.getvalue()})
    pg.locator('#libbody .row .meta b').first.click()
    pg.wait_for_function('S.current?.s==="local" && S.playing')
    # Simulate this caller's *previously saved local* edit. This also keeps
    # lyrics/editor independent of third-party providers during the test.
    pg.evaluate("""() => localStorage.setItem('mw.custom_lyrics.'+trackKey(S.current),
      JSON.stringify({source:'custom',synced:true,lines:[{at:0.5,text:'TEST ROW A'}]}))""")
    pg.locator('#np-open').click();pg.locator('#mfp-tabs [data-pane=lyrics]').click()
    cta=pg.locator('#lyr-edit-alt')
    cta.wait_for();rect=cta.bounding_box();assert rect and rect['height']>=44
    assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
    cta.click();editor=pg.locator('#lyric-edit-text')
    assert editor.input_value()=='[00:00.50] TEST ROW A',editor.input_value()
    editor.fill('[offset:100]\n[00:02.30][00:03.30] TEST ROW B')
    pg.locator('#lyric-edit-save').click()
    pg.wait_for_selector('#lyric-edit-modal',state='hidden')
    saved=pg.evaluate("JSON.parse(localStorage.getItem('mw.custom_lyrics.'+trackKey(S.current)))")
    assert saved['lines']==[{'at':2.2,'text':'TEST ROW B'},{'at':3.2,'text':'TEST ROW B'}],saved
    pg.locator('#lyr-edit-alt').click()
    assert editor.input_value()=='[00:02.20] TEST ROW B\n[00:03.20] TEST ROW B'
    pg.locator('#lyric-edit-cancel').click()
    assert not errors,errors;print('Mobile local import → Lyrics → editor prefill/save/reopen: PASS')
    browser.close()
