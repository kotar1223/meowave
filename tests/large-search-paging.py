"""Large search results through real input/filter/pager and row actions.
Usage: python tests/large-search-paging.py dist /path/to/chromium
Synthetic metadata only; no copyrighted media, provider requests or audio.
"""
import sys,mimetypes,time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve();host='large-search.test'
def serve(r):
 u=urlparse(r.request.url)
 if u.hostname!=host:return r.abort()
 f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
 if not f.is_file() or not f.is_relative_to(root):return r.fulfill(status=404,body='')
 return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def run_query(p,query,n):
 q=p.locator('#q');q.fill(query);q.press('Enter');p.wait_for_function('n=>SEARCH_HITS.length===n&&Number(document.querySelector("#hits")?.dataset.resultCount)===n',arg=n)
def exact_focus(p,id):
 assert p.evaluate('document.activeElement?.closest(".row")?.dataset.track')==id,p.evaluate('document.activeElement.outerHTML')
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
 for w,h,mob in [(320,640,True),(390,844,True),(1366,800,False)]:
  for legacy in [False,True]:
   p=browser.new_page(viewport={'width':w,'height':h},is_mobile=mob,has_touch=mob,reduced_motion='reduce',service_workers='block');p.route('**/*',serve);errors=[];p.on('pageerror',lambda e: errors.append(str(e)));p.add_init_script('localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}))');p.goto('https://'+host+'/?mobile='+str(int(mob)));p.wait_for_function("window.MW_LEGACY_READY&&document.documentElement.dataset.focusReady==='true'&&document.querySelector('#splash').hidden")
   p.evaluate('''() => {for(let i=0;i<5000;i++)TRACKS.push({id:'synth-'+i,s:'local',mode:'local',a:'Fixture Artist '+(i%100),t:'Fixture Tune '+i+' Cluster '+(i%5),d:11,fav:true,favAt:5000-i})}''')
   if legacy:p.evaluate('window.IntersectionObserver=undefined')
   p.locator('[data-nav=search]').click();t=time.monotonic();run_query(p,'Fixture',5000);p.wait_for_selector('.s2-alltr');ms=round((time.monotonic()-t)*1000)
   hits=p.locator('#hits');rows=hits.locator('.row');more=hits.locator('.rows-more');assert rows.count()==60 and hits.locator('.row:visible').count()==8 and more.is_hidden()
   assert '5000' in p.locator('.s2-alltr').inner_text() and hits.locator('*').count()<1500
   p.locator('.s2-alltr').focus();p.keyboard.press('Enter');assert p.locator('.s2-filt [data-s2f=tracks]').evaluate('e=>e===document.activeElement');p.wait_for_selector('#hits .rows-more button')
   # Trigger actual focused pager for fallback; use one observed scroll for IO.
   if legacy:
    for i in [60,180]:
     more.locator('button').focus();p.keyboard.press('Enter');p.wait_for_function('n=>document.querySelectorAll("#hits .row").length===n+120',arg=i);exact_focus(p,'synth-'+str(i))
   else:
    for target in [180,300]:
     p.evaluate('document.querySelector("#hits .rows-more").scrollIntoView({block:"end"})');p.wait_for_function('n=>document.querySelectorAll("#hits .row").length===n',arg=target)
   assert rows.count()==300
   assert rows.evaluate_all('e=>new Set(e.map(x=>x.dataset.track)).size')==300
   # Use the real click handler, intercept ONLY playback instead of creating audio.
   p.evaluate('()=>{window.playFixture=[];setTrack=(track,play,reset,ctx)=>{playFixture.push({id:track.id,s:track.s,ctx})}}')
   far=rows.nth(250).locator('[data-row-play]');far.focus();p.keyboard.press('Enter');assert p.evaluate('playFixture.at(-1)')=={'id':'synth-250','s':'local','ctx':'search'};assert p.evaluate('listFor("search").length')==5000
   # New broad query must not inherit 300 reached rows, and its scroll starts above first result.
   run_query(p,'Cluster 2',1000);assert rows.count()==60 and p.locator('#v-search').evaluate('n=>n.scrollTop')<=1
   assert p.evaluate('SEARCH_HITS.every(x=>x.t.endsWith("Cluster 2"))')
   # Repeat with rapid edits; only the last, narrow query gets displayed.
   q=p.locator('#q');q.fill('Cluster 1');q.fill('Fixture Tune 4999');q.press('Enter');p.wait_for_function('SEARCH_HITS.length===1&&SEARCH_HITS[0].id==="synth-4999"&&document.querySelector("#hits .row")?.dataset.track==="synth-4999"');p.wait_for_timeout(350);assert rows.count()==1 and rows.first.get_attribute('data-track')=='synth-4999'
   assert p.evaluate('document.querySelector("#v-search").scrollWidth<=document.querySelector("#v-search").clientWidth+1')
   assert not errors,errors;print(w,'fallback' if legacy else 'observer',f'{ms}ms, 5000 total/60 initial, preview 8, loaded 300, exact far playback id/full context, query isolation and rapid edits PASS',flush=True);p.close()
 # Remote shelves below are delayed in a synthetic IPC fixture; no service is contacted.
 p=browser.new_page(viewport={'width':320,'height':640},is_mobile=True,reduced_motion='reduce',service_workers='block');p.route('**/*',serve);err=[];p.on('pageerror',lambda e:err.append(str(e)));p.add_init_script('''localStorage.setItem("meowave",JSON.stringify({ob:true,lang:"en",lite:true}));window.holdCards=null;window.__TAURI__={core:{invoke:async(cmd,q)=>{if(cmd==="stream_info")return {port:18921};if(cmd==="list_connected_services")return [];if(cmd==="api_search")return {tracks:[]};if(cmd==="search_cards")return new Promise(r=>window.holdCards=()=>r([{title:"artists",cards:[{kind:"artist",id:"invented-artist",s:"sp",t:"Synthetic remote artist"}]}]));return null}},event:{listen:async()=>()=>{}}};''')
 p.goto('https://'+host+'/?mobile=1');p.wait_for_function("window.MW_LEGACY_READY&&document.documentElement.dataset.focusReady==='true'&&document.querySelector('#splash').hidden")
 p.evaluate('''()=>{for(let i=0;i<300;i++)TRACKS.push({id:'late-'+i,s:'local',mode:'local',a:'Invented local',t:'Needle '+i,d:15});const s=SERVICES.find(s=>s.id==='sp');s.conn=true;s.on=true;}''');p.locator('[data-nav=search]').click();run_query(p,'Needle',300);p.wait_for_function('!!holdCards');assert p.locator('#sres').get_attribute('data-s2f') is None
 row=p.locator('#hits .row').nth(30).locator('[data-row-play]');row.focus();before=row.bounding_box()['y'];p.evaluate('holdCards()');p.wait_for_selector('.s2-filt [data-s2f=tracks]');assert p.locator('#sres').get_attribute('data-s2f')=='tracks';exact_focus(p,'late-30');assert abs(row.bounding_box()['y']-before)<3,(before,row.bounding_box())
 assert not err,err;print('delayed synthetic provider cards cannot collapse actively read tracks or steal row focus/position: PASS',flush=True);p.close();browser.close()
