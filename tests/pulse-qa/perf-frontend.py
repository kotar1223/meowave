"""Comparable browser FRONTEND measurements, not native APK start time or RSS.
Usage: python perf-frontend.py DIST CHROMIUM REPORT_JSON COMMIT [RUNS=5]
Fresh contexts, same headless Chromium, all external network blocked, no account.
Default-background and explicitly-off background are sampled separately.
"""
import gzip,json,mimetypes,statistics,sys,time,os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve(); EXE=sys.argv[2]; OUT=Path(sys.argv[3]); COMMIT=sys.argv[4]; N=int(sys.argv[5]) if len(sys.argv)>5 else 5
EXPECT_REACT=os.getenv('MEOWAVE_PERF_EXPECT_REACT','0')=='1'
UA='Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'
def serve(r):
    u=urlparse(r.request.url)
    if u.hostname!='meowave.test':return r.abort()
    dest=(ROOT/(u.path.lstrip('/') or 'index.html')).resolve()
    if not dest.is_file() or not dest.is_relative_to(ROOT):return r.fulfill(status=404,body='')
    return r.fulfill(path=dest,content_type=mimetypes.guess_type(dest)[0] or 'application/octet-stream')
def percentile(x,q):
    a=sorted(x);return a[min(len(a)-1,max(0,int((len(a)-1)*q+.5)))]
def summary(samples):
    metrics=[k for k in samples[0] if isinstance(samples[0][k],(int,float))]
    return {k:{'median':round(statistics.median([s[k] for s in samples]),2),'min':round(min(s[k] for s in samples),2),'max':round(max(s[k] for s in samples),2)} for k in metrics}
def total_payload():
    files=[p for p in ROOT.rglob('*') if p.is_file() and p.suffix.lower() in ('.js','.mjs','.css','.html')]
    grouped={}
    for p in files:
        d=p.read_bytes()
        k=p.suffix
        a=grouped.setdefault(k,{'count':0,'raw':0,'gzip':0})
        a['count']+=1;a['raw']+=len(d);a['gzip']+=len(gzip.compress(d))
    return {'groups':grouped,'total_raw':sum(x['raw'] for x in grouped.values()),'total_gzip':sum(x['gzip'] for x in grouped.values()),'dist_bytes':sum(p.stat().st_size for p in ROOT.rglob('*') if p.is_file())}
def run(browser,mobile,bgoff):
    w,h=(390,844) if mobile else (1366,800)
    opts=dict(viewport={'width':w,'height':h},device_scale_factor=1,locale='ru-RU',service_workers='block',reduced_motion='no-preference')
    if mobile:opts.update(is_mobile=True,has_touch=True,user_agent=UA)
    ctx=browser.new_context(**opts)
    ctx.add_init_script(("""localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'ru',theme:'dark',accent:'none',lite:false,x:{cbg:false}}));
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8}); Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
      window.qaLong=[];
      try{new PerformanceObserver(l=>qaLong.push(...l.getEntries().map(e=>({start:e.startTime,duration:e.duration})))).observe({type:'longtask',buffered:true})}catch{}
    """+("localStorage.setItem('mw.bg.mode','off');" if bgoff else "")))
    ctx.route('**/*',serve)
    p=ctx.new_page();p.set_default_timeout(10000)
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    outside=[]
    p.on('request',lambda r:outside.append(r.url) if urlparse(r.url).scheme in ('http','https') and urlparse(r.url).hostname!='meowave.test' else None)
    try:
        # Navigation starts a fresh site context; browser process is reused.
        p.goto('https://meowave.test/?mobile='+('1' if mobile else '0'),wait_until='domcontentloaded')
        p.wait_for_function("""()=>{let e=document.querySelector('#start'),ob=document.querySelector('#ob');return !!e&&e.getClientRects().length>0&&(!ob||ob.hidden)&&document.querySelector('#v-home')?.dataset.active==='true'&&(window.MW_LEGACY_READY||document.readyState!=='loading')}""")
        if EXPECT_REACT:
            p.wait_for_function("document.documentElement.dataset.focusReady==='true' && document.querySelector('#rail')?.dataset.focusReact==='true' && !!document.querySelector('#focus-root')")
        # Browser timing includes Playwright's ready poll; no OS/device startup.
        ready=p.evaluate("""()=>{let n=performance.getEntriesByType('navigation')[0];return {
          ready:performance.now(),dcl:n.domContentLoadedEventEnd,
          load:n.loadEventEnd,nodes:document.querySelectorAll('*').length,
          long_tasks:qaLong.length,long_task_ms:qaLong.reduce((a,x)=>a+x.duration,0),
          initial_resources:performance.getEntriesByType('resource').map(e=>({url:e.name,type:e.initiatorType}))}}""")
        try:
            cd=ctx.new_cdp_session(p)
            h=cd.send('Runtime.getHeapUsage')
            ready['js_heap_used_bytes']=h['usedSize']
            if 'embedderHeapUsedSize' in h:ready['embedder_heap_used_bytes']=h['embedderHeapUsedSize']
            cd.detach()
        except Exception:pass
        # Actual nav click and stable active view (not a synthetic render call).
        for view,k in [('library','nav_media_ms'),('home','nav_wave_ms')]:
            p.evaluate("(v)=>{window.qaNavAt=0;document.querySelector('[data-nav='+v+']').addEventListener('click',()=>{qaNavAt=performance.now()},{once:true,capture:true})}",view)
            t=time.perf_counter();p.locator('[data-nav="'+view+'"]').first.click()
            p.wait_for_function("v=>document.querySelector('#v-'+v)?.dataset.active==='true'",arg=view)
            ready[k+'_wall']=(time.perf_counter()-t)*1000
            ready[k]=p.evaluate("qaNavAt?performance.now()-qaNavAt:0")
        # CPU/render pacing in the current headless browser, not native FPS.
        d=p.evaluate("""async duration=>await new Promise(resolve=>{
           let ts=[],first=0,last=0;
           function f(t){if(!first)first=t;if(last)ts.push(t-last);last=t;
             if(t-first<duration)requestAnimationFrame(f);else resolve(ts)}
           requestAnimationFrame(f)
        })""",820)
        if d:
            ready['raf_median_ms']=statistics.median(d)
            ready['raf_p95_ms']=percentile(d,.95)
            ready['raf_over_25ms_pct']=100*sum(x>25 for x in d)/len(d)
        ready['final_nodes']=p.evaluate("document.querySelectorAll('*').length")
        ready['outside_attempts']=len(outside);ready['errors']=errs
        assert not errs,errs
        # Resource files actually requested by startup. Do not fetch anything
        # extra; derive byte counts from the already-built local dist.
        startup={}
        for q in ready.pop('initial_resources'):
            u=urlparse(q['url']);path=(ROOT/u.path.lstrip('/')).resolve()
            if u.hostname=='meowave.test' and path.is_relative_to(ROOT) and path.is_file():
                startup[q['url']]=path.stat().st_size
        ready['startup_resource_count']=len(startup)
        ready['startup_resource_bytes']=sum(startup.values())
        ready['top_startup_resources']=[(urlparse(u).path,size) for u,size in sorted(startup.items(),key=lambda x:-x[1])[:10]]
        return ready
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    report={'commit':COMMIT,'react_mount_required':EXPECT_REACT,'browser_version':browser.version,'kind':'browser frontend; cold contexts in reused headless browser; no device/OS metrics','payload':total_payload(),'runs':{}}
    for mobile in [False,True]:
        for off in [False,True]:
            label=('android-390x844' if mobile else 'desktop-1366x800')+('-forced-background-off' if off else '-default-background')
            a=[]
            for _ in range(N):a.append(run(browser,mobile,off))
            stats=summary(a);report['runs'][label]={'samples':a,'summary':stats};print(label,json.dumps(stats,ensure_ascii=False),flush=True)
    browser.close()
OUT.parent.mkdir(parents=True,exist_ok=True)
OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2))
