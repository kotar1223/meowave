"""Focus's actual grouped More hub and route accessibility. No account data.
Usage: python focus-navigation.py DIST CHROMIUM SCREENSHOTS
"""
from interface import *
ROUTES=['profile','people','chats','rooms','top','settings']
def target(p,route):
    return p.locator('#v-more [data-nav='+route+'],#focus-more-'+route+',#v-more [data-more-nav='+route+']').first
def active(p,view):return p.evaluate("v=>document.querySelector('#v-'+v)?.dataset.active==='true'",view)
def active_more(p):
    p.wait_for_function("document.querySelector('#v-more')?.dataset.active==='true'")
def go_more(p,keyboard=False):
    b=p.locator('#nav-more-btn');b.wait_for(state='visible')
    if keyboard:b.focus();p.keyboard.press('Enter')
    else:b.click()
    active_more(p)
    target(p,'profile').wait_for(state='visible')
def verify_rail(p):
    extra=p.locator('.rail [data-nav]').evaluate_all("""es=>es.filter(e=>{
      if(!['profile','people','chats','rooms','top','settings'].includes(e.dataset.nav))return false;
      const r=e.getBoundingClientRect();
      let n=e;
      while(n){let s=getComputedStyle(n);if(s.display==='none'||s.visibility==='hidden'||parseFloat(s.opacity)===0||s.pointerEvents==='none')return false;n=n.parentElement}
      return r.width>0&&r.height>0&&r.left<innerWidth&&r.right>0&&r.top<innerHeight&&r.bottom>0
    }).map(e=>e.dataset.nav)""")
    assert not extra,('social extra still separately occupies global navigation',extra)
def route_back(p):
    # Prefer the visible back affordance when exposed. The single More nav
    # itself is also an intentional way back to its group.
    candidates=['#more-back','#focus-more-back','.focus-more-back','#focus-back-more','[data-more-back]']
    for s in candidates:
        if visible(p,s):
            p.locator(s).first.click();active_more(p);return
    go_more(p)
def run(browser,w,h,mobile):
    label=('android' if mobile else 'desktop')+f'-{w}x{h}'
    ctx,p,errs=boot(browser,w,h,mobile)
    try:
        if p.locator('#focus-root').count():
            p.wait_for_function("document.documentElement.dataset.focusReady==='true'&&document.querySelector('#rail').dataset.focusReact==='true'")
        verify_rail(p)
        go_more(p,keyboard=True);overflow(p)
        b=p.locator('#nav-more-btn').bounding_box()
        if mobile:assert b['height']>=43.5 and b['width']>=43.5,b
        snap(p,label+'-more')
        for route in ROUTES:
            t=target(p,route);t.wait_for(state='visible')
            assert t.evaluate("e=>e.tagName==='BUTTON'||e.tagName==='A'||(e.getAttribute('role')==='button'&&e.tabIndex>=0)"),(route,'not keyboard actionable')
            assert name(p,t).strip(),(route,'no accessible name')
            if mobile:
                box=t.bounding_box()
                assert box['height']>=43.5 and box['width']>=43.5,(route,box)
            t.evaluate("e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})")
            assert t.evaluate("e=>{let b=e.getBoundingClientRect();return e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))}"),(route,'route occluded')
            # Actual keyboard activation, not direct routing API.
            t.focus();p.keyboard.press('Enter')
            if route=='settings':
                p.wait_for_function("document.querySelector('#setov')?.dataset.open==='true'")
                assert visible(p,'#settabs [data-stab=look]')
                p.keyboard.press('Escape')
                p.wait_for_function("document.querySelector('#setov')?.dataset.open!=='true'")
                active_more(p)
                restored=target(p,route).evaluate("e=>document.activeElement===e")
                assert restored, 'closing settings did not restore focus to the More row'
            else:
                p.wait_for_function("v=>document.querySelector('#v-'+v)?.dataset.active==='true'",arg=route)
                snap(p,label+'-'+route)
                if route=='top':overflow(p)
                route_back(p)
            verify_rail(p)
        # More must never remove main routes. Navigation is accessible again.
        for r in ['home','search','library','more']:
            b=p.locator('#nav-more-btn' if r=='more' else '.rail [data-nav='+r+']').first
            b.focus();p.keyboard.press('Enter')
            p.wait_for_function("v=>document.querySelector('#v-'+v)?.dataset.active==='true'",arg=r)
        assert not errs,errs
        print('PASS',label,'single More hub, all six actual routes, back/focus/keyboard, primary nav, no extra global rail',flush=True)
    finally:ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    failures=[]
    for case in [(320,640,True),(390,844,True),(1366,800,False)]:
        try:run(browser,*case)
        except Exception as e:failures.append((case,str(e)));print('FAIL',case,e,flush=True);traceback.print_exc()
    browser.close();assert not failures,failures
