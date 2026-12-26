"""Optional Focus appearance/Lines acceptance. Offline route fixture, no real music."""
from interface import *
PULSE='#hero .mw-pulse-art'
def check_wave(browser,w,h,mobile,reduced='reduce'):
    ctx,p,errs=boot(browser,w,h,mobile,reduced)
    try:
        art=p.locator(PULSE)
        art.wait_for(state='visible')
        assert art.get_attribute('data-variant')=='ribbon'
        assert art.locator('.mw-pulse-drift path').count()==16
        assert art.locator('.mw-pulse-drift path[fill=none]').count()==16
        wave_appearance_open(p,mobile)
        p.locator('[data-pulse-color=accent]').click()
        key=p.locator('#pulse-glow');key.focus();key.press('End');key.press('ArrowLeft')
        p.locator('[data-pulse-style=lines]').click()
        assert p.locator('[data-pulse-style=lines]').get_attribute('aria-pressed')=='true'
        assert art.get_attribute('data-variant')=='lines'
        assert art.get_attribute('data-color-mode')=='accent'
        assert art.get_attribute('data-glow')=='95'
        snap(p,f'lines-settings-{w}')
        wave_appearance_close(p,keyboard=False)
        assert art.locator('.mw-pulse-drift-0 path,.mw-pulse-drift-1 path').count()==28
        assert art.evaluate("e=>getComputedStyle(e).pointerEvents")== 'none'
        assert art.get_attribute('data-energy')=='0.000'
        if reduced=='reduce':assert art.get_attribute('data-motion')=='off'
        overflow(p);snap(p,f'lines-{w}')
        wave_appearance_open(p,mobile)
        p.locator('[data-pulse-style=impulse]').click()
        wave_appearance_close(p,keyboard=False)
        assert art.locator('.mw-pulse-drift-0 path,.mw-pulse-drift-1 path').count()==20
        wave_appearance_open(p,mobile)
        p.locator('[data-pulse-style=lines]').click();wave_appearance_close(p,keyboard=False)
        assert p.evaluate("localStorage.getItem('mw.pulse.style')")=='lines'
        p.reload();p.wait_for_function('window.MW_LEGACY_READY')
        p.locator(PULSE+'[data-variant=lines]').wait_for(state='visible')
        assert p.locator(PULSE).get_attribute('data-color-mode')=='accent'
        assert p.locator(PULSE).get_attribute('data-glow')=='95'
        assert not errs,errs
        print('PASS Lines shape, settings, restart persistence, palette/glow isolation',w,h,mobile,flush=True)
    finally:ctx.close()
if __name__=='__main__':
 with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    for case in [(1366,800,False),(390,844,True),(320,640,True)]:check_wave(b,*case)
    b.close()
