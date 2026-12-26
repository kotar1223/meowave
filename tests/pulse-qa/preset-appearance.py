"""Appearance optional patch: real UI offline with generated fixture files."""
from interface import *
def open_look(p):
    more(p,'settings');p.locator('#settabs [data-stab=look]').click()
    p.locator('#settings-cz-jump').click();p.locator('#cz-presets-section').wait_for(state='visible')
    p.wait_for_function("document.activeElement?.id==='cz-presets-section'")
def apply_preset(p,preset,accept=True):
    p.locator('[data-czp='+preset+']').click();p.locator('#modal[data-open=true]').wait_for(state='visible')
    p.locator('#modal-ok' if accept else '#modal-cancel').click();p.wait_for_function("document.querySelector('#modal').dataset.open!=='true'")
    p.wait_for_timeout(120)
def inspect(p,mobile,label):
    # Migrated flat seek and previous inactive light colors are real values.
    raw={'a':{'seekWave':0,'radius':12,'fpTitleAlign':'center'},'d':{'bg':'#151515'},'l':{'bg':'#efe8db'}}
    p.evaluate('v=>MWCZ.set(v)',raw)
    before=p.evaluate('MWCZ.get()')
    assert before['a']['seekStyle']=='classic' and 'seekWave' not in before['a']
    assert p.evaluate('CZ_FLAT===true')
    assert p.locator('[data-czp=paper]').is_disabled()
    apply_preset(p,'soft',False)
    assert p.evaluate('MWCZ.get()')==before
    apply_preset(p,'soft')
    after=p.evaluate('MWCZ.get()')
    assert after['a']['radius']==32 and after['a']['seekStyle']=='classic' and after['a']['fpTitleAlign']=='center',after
    assert after['l']==before['l'] and 'bg' not in after['d'],after
    assert p.locator('[data-czp=soft]').get_attribute('aria-pressed')=='true'
    assert p.locator('#cz-preset-undo').is_visible()
    snap(p,label+'-presets');overflow(p)
    p.locator('#cz-preset-undo').click()
    assert p.evaluate('MWCZ.get()')==before
    assert p.locator('#cz-preset-undo').is_hidden()
    # Independent style controls and reset honor existing state.
    p.locator('.cz-g[data-g=bar]>summary').click()
    p.locator('#cz-seekStyle [data-v=thin]').click()
    assert p.evaluate("MWCZ.get().a.seekStyle==='thin' && CZ_FLAT===true")
    assert p.evaluate("getComputedStyle(document.querySelector('#btrack .m3w-path')).strokeWidth")=='2px'
    p.locator('#cz-seekStyle [data-v=wave]').click()
    assert p.evaluate("!MWCZ.get().a.seekStyle && !CZ_FLAT")
    p.locator('.cz-g[data-g=fp]>summary').click()
    p.wait_for_function("document.querySelector('#cz-fpTitleAlign [data-v=center]').getAttribute('aria-pressed')==='true'")
    if not mobile:
        p.locator('#cz-fpStageQueue').click()
        assert p.evaluate("MWCZ.get().a.fpStageQueue===0")
    p.locator('#settings-fp-jump').click()
    p.locator('#fp-settings-popover[data-open=true]').wait_for(state='visible')
    assert p.locator('#fp-bg-mode-group').is_visible()
    assert p.evaluate("!S.playing")
    assert p.locator('.fpx-titles').evaluate("e=>getComputedStyle(e).textAlign")=='center'
    if not mobile:
        assert p.locator('#fpc .fpx').get_attribute('data-focus-stage-queue')=='false'
    p.locator('#fpset-close').click();p.evaluate('closeFP()')
    if not mobile:
        # Real local import, queue tab still opens independent of stage setting.
        import_files(p,False)
        p.locator('#libbody .row').first.locator('.meta b').click()
        p.wait_for_function("S.playing")
        open_player(p,False)
        assert p.locator('#fpc .fpx').get_attribute('data-focus-stage-queue')=='false'
        p.locator('[data-focus-fp=queue]').click();p.locator('#fpq').wait_for(state='visible')
        p.evaluate('closeFP()');p.locator('#play').click()
    open_look(p)
    p.locator('#theme [data-v=light]').click()
    p.wait_for_function("document.documentElement.dataset.theme==='light'")
    assert p.locator('[data-czp=oled]').is_disabled() and p.locator('[data-czp=paper]').is_enabled()
    apply_preset(p,'paper')
    assert p.evaluate("MWCZ.get().l.bg==='#f3eee4' && MWCZ.get().d.bg==='#151515'")
    p.locator('#cz-preset-undo').click();assert p.evaluate("MWCZ.get().l.bg==='#efe8db'")
    snap(p,label+'-light');overflow(p)

def run(browser,w,h,mobile):
    ctx,p,errs=boot(browser,w,h,mobile)
    try:
        open_look(p);inspect(p,mobile,str(w))
        assert not errs,errs
        print('PASS presets, confirm/cancel, undo, inactive theme, seek migration, alignment, real settings shortcut, queue navigation',w,h,flush=True)
    finally:ctx.close()
if __name__=='__main__':
 with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=EXE,args=['--no-sandbox','--mute-audio'])
    for case in [(1366,800,False),(390,844,True),(320,640,True)]:run(b,*case)
    b.close()
