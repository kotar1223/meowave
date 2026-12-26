"""Use actual Media/Favorites route and synthetic metadata only. Assert DOM
window growth, help on old engines without IntersectionObserver, safe labels.
Usage: python tests/focus-large-library.py DIST CHROMIUM"""
import sys,time,mimetypes
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]; host="rows.fixture.test"
def serve(route):
    parsed=urlparse(route.request.url)
    if parsed.hostname!=host:return route.abort()
    f=(ROOT/(parsed.path.lstrip("/") or "index.html")).resolve()
    if not f.is_file() or ROOT not in f.parents:return route.fulfill(status=404,body="")
    route.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    for legacy_io in [False,True]:
        ctx=browser.new_context(viewport={"width":850,"height":700},reduced_motion="reduce",service_workers="block")
        ctx.route("**/*",serve);pg=ctx.new_page()
        # Isolate compatibility emulation to list paging; other real app
        # features are allowed to use the browser implementation during startup.
        pg.goto('https://'+host);pg.wait_for_selector('html[data-focus-ready=true]',state='attached')
        for _ in range(5):pg.locator('#obnext').click()
        pg.locator('[data-nav=library]').click()
        pg.evaluate('''() => {for(let i=0;i<1800;i++)TRACKS.push({id:"row-"+i,s:"local",mode:"local",a:"Fixture",t:"Example "+i,fav:true,d:15})}''')
        if legacy_io:pg.evaluate('window.IntersectionObserver=undefined')
        pg.locator('#libtabs [data-tab=fav]').click()
        rows=pg.locator('#libbody .row');pg.wait_for_function('document.querySelectorAll("#libbody .row").length>=60')
        assert rows.count()==60,rows.count()
        for target in [180,300,420]:
            # Read and scroll the current actual node in one browser turn.
            # Actionability retries on a stale observer sentinel can scroll
            # multiple batches without representing one physical gesture.
            top=pg.evaluate("""() => {document.querySelector('#libbody .rows-more').scrollIntoView({block:'end'});
                return document.getElementById('v-library').scrollTop;}""")
            if legacy_io:pg.locator('#libbody .rows-more button').press('Enter')
            pg.wait_for_function('n=>document.querySelectorAll("#libbody .row").length>=n',arg=target)
            # Verify quiescence through multiple complete layout/IO cycles;
            # the sentinel must not drag the viewport through further batches.
            pg.evaluate("""() => new Promise(resolve=>{let frames=0;function frame(){
                if(++frames===12)resolve(true);else requestAnimationFrame(frame);}requestAnimationFrame(frame);})""")
            n=rows.count();new_top=pg.locator('#v-library').evaluate('n=>n.scrollTop')
            assert n==target and new_top<top+700,(target,n,top,new_top)
        assert rows.first.locator('.meta b').first.text_content()!=""
        # A re-render keeps reached offset, doesn't reset list or duplicate IDs.
        before,after,unique=pg.evaluate("""() => {
          const q=()=>document.querySelectorAll('#libbody .row'), before=q().length;
          renderLib();const live=q();
          return [before,live.length,new Set(Array.from(live,n=>n.getAttribute('data-track'))).size];
        }""")
        assert after==before and unique==after,(before,after,unique)
        assert pg.locator('#libbody .rows-more').count()==1
        print("rows:", "keyboard fallback" if legacy_io else "observer", "passed 1800 rows, initial 60; reached",rows.count())
        ctx.close()
    browser.close()
