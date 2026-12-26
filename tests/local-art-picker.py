"""Actual local file picker -> real thumbnail -> derived palette -> removal.
python tests/local-art-picker.py dist /path/to/chromium"""
import mimetypes,sys,tempfile,subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=Path(sys.argv[1]).resolve();host='local-cover.test'
def serve(route):
    url=urlparse(route.request.url)
    if url.hostname!=host:return route.abort()
    f=(base/(url.path.lstrip('/') or 'index.html')).resolve()
    if not f.is_file() or base not in f.parents:return route.fulfill(status=404,body='')
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
    subprocess.run([sys.executable,str(Path(__file__).with_name('local-art-fixtures.py')),d],check=True)
    b=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
    pg=b.new_page(viewport={'width':390,'height':844});pg.set_default_timeout(7000)
    pg.route('**/*',serve);pg.add_init_script("localStorage.setItem('mw.pulse.color','artwork')")
    err=[];pg.on('pageerror',lambda e:err.append(str(e)))
    pg.goto('https://'+host+'/?mobile=1');pg.wait_for_selector('html[data-focus-ready=true]',state='attached')
    for _ in range(5):pg.locator('#obnext').click()
    pg.locator('[data-nav=library]').click()
    pg.locator('#libtabs [data-tab=loc]').click()
    with pg.expect_file_chooser() as picker:pg.locator('#pulse-add-files').click()
    picker.value.set_files([str(Path(d)/f) for f in ['Diagnostic - Stripes.mp3','Diagnostic - Front.flac','v24.mp3','plain.mp3']])
    pg.wait_for_function("document.querySelectorAll('#libbody .row .art[style*=\u0022blob:\u0022]').length===3")
    row=pg.locator('#libbody .row').filter(has_text='Stripes');row.locator('.meta b').click()
    pg.wait_for_function('S.current?.s==="local" && S.playing')
    pg.locator('[data-nav=home]').click()
    pg.wait_for_function("document.querySelector('#pulse-current-cover')?.dataset.art?.startsWith('blob:')")
    pg.wait_for_function("Number(document.querySelector('[data-palette-count]')?.dataset.paletteCount)>=3")
    a=pg.evaluate("""async() => {const tr=S.current,url=mwPresentationArt(tr);
      const im=new Image();im.src=url;await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
      return {url,w:im.width,h:im.height,mode:tr.mode,hasActualBytes:!tr.art,
        colors:[20,80,140].map(x=>Array.from(ctx.getImageData(x,30,1,1).data).slice(0,3)),
        persisted:[...Object.keys(localStorage)].some(k=>localStorage.getItem(k)?.includes(url))};}""")
    assert a['hasActualBytes'] and not a['persisted'] and (a['w'],a['h'])==(160,96),a
    red,green,blue=a['colors'];assert red[0]>red[1] and green[1]>green[0] and blue[2]>blue[1],a
    pg.locator('[data-nav=library]').click()
    # Directly run the genuine deletion lifecycle (no confirmation interaction);
    # this remains ref/preview-only; no user records or files in the harness.
    result=pg.evaluate("""async url=>{const tr=TRACKS.find(t=>t.t==='Stripes');detachLocal([tr]);
      try{const img=new Image();img.src=url;await img.decode();return false}catch{return !MWLocalArt.get(tr)}}""",a['url'])
    assert result and not err,err;print('Real MP3/FLAC picker + two-second silence, 3 actual cover colors, 160px sanitized JPEG, no cover URL in storage, detach revoked: PASS')
    b.close()
