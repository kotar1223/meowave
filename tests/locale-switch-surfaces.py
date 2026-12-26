"""Offline R7 locale regression through the real UI. Usage:
python tests/locale-switch-surfaces.py DIST CHROMIUM [SCREENSHOT_DIR]
No user accounts, external requests or copyrighted playback fixtures.
"""
import io, mimetypes, sys, wave
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root=Path(sys.argv[1]).resolve(); host='locale-regression.test'
shots=Path(sys.argv[3]).resolve() if len(sys.argv)>3 else None
if shots: shots.mkdir(parents=True,exist_ok=True)
ua='Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36'
def serve(route):
    u=urlparse(route.request.url)
    if u.hostname!=host:return route.abort()
    f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
    if root not in f.parents or not f.is_file():return route.fulfill(status=404,body='')
    route.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def eq(p,sel,attr,want):
    loc=p.locator(sel).first
    value=loc.text_content() if attr=='text' else loc.get_attribute(attr)
    assert value==want,(sel,attr,value,want)

def check_control_copy(p,lang):
    en=lang=='en'; variants=[
      ('#rv-tone-v','text','warm','тёплый'),('#lc-sleep-v','text','Off','Выключен'),
      ('#sp-speed-v + span','text','Hz','Гц'),('#lc-trans-v','text','Off','Выключен'),
      ('#dl-dir','text','not set','не выбрана'),('#locinfo','text','Nothing added yet','Пока ничего не добавлено'),
      ('#disbox','text','Nothing hidden yet','Пока ничего не скрыто'),
      ('#cz-bg','aria-label','App background','Фон приложения'),('#cz-panel [data-rs]','aria-label','Reset','Сбросить'),
      ('#vol','aria-label','Volume','Громкость'),
      ('#fp-font-select option[value=""]','text','Golos Text (default)','Golos Text (по умолчанию)')]
    for sel,attr,eng,rus in variants:
        if sel=='#locinfo' and p.evaluate("TRACKS.some(t=>t.s==='local')"):continue
        eq(p,sel,attr,eng if en else rus)

def check_shell(p,lang):
    en=lang=='en'
    eq(p,'#focus-collections-title','text','Meowave collections' if en else 'Подборки Meowave')
    eq(p,'[data-focus-route=search] [data-i18n]','text','Search' if en else 'Поиск')
    p.locator('#wv-tune').click();p.locator('#wave-look-open').click()
    eq(p,'[data-pulse-style=ribbon] .pulse-style-name','text','Ribbon' if en else 'Лента')
    p.keyboard.press('Escape');p.keyboard.press('Escape');p.wait_for_selector('#wvs',state='hidden')
    p.locator('#nav-more-btn').click();p.locator('#focus-more-chats').click();p.wait_for_selector('#comm-title')
    # Brand names may be English in Russian; actual user names/messages are never transliterated.
    eq(p,'#comm-title','text','Communications' if en else 'Общение')
    eq(p,'#comm-tab-chats','text','Chats' if en else 'Чаты')
    p.keyboard.press('Escape');p.locator('[data-nav=home]').click()

def run(browser,width,height,start,mobile):
    opts=dict(locale=start,viewport={'width':width,'height':height},reduced_motion='reduce',service_workers='block',has_touch=mobile,is_mobile=mobile)
    if mobile:opts['user_agent']=ua
    ctx=browser.new_context(**opts);ctx.route('**/*',serve);ctx.route_web_socket('**/*',lambda ws:ws.close())
    p=ctx.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto('https://'+host+'/?mobile='+str(int(mobile)))
    p.wait_for_function('window.MW_LEGACY_READY&&document.documentElement.dataset.focusReady==="true"')
    if mobile:assert p.locator('html').get_attribute('lang')==start
    # Name of each language is always an autonym; its subtitle follows UI locale.
    p.locator('#oblang [data-v='+start+']').click()
    eq(p,'#oblang [data-v=ru] small','text','Russian interface' if start=='en' else 'Интерфейс на русском')
    eq(p,'#oblang [data-v=en] b','text','English')
    p.locator('#obnext').click()
    eq(p,'#obaccent .tone-chip','title','Primary' if start=='en' else 'Основной')
    for _ in range(4):p.locator('#obnext').click()
    p.wait_for_selector('#ob',state='hidden');check_control_copy(p,start);check_shell(p,start)
    # Visible settings action for the language switch; the cached FP exists before it.
    p.locator('[data-nav=library]').click();p.locator('#libtabs [data-tab=loc]').click()
    data=io.BytesIO()
    with wave.open(data,'wb') as w:w.setparams((1,2,8000,0,'NONE',''));w.writeframes(b'\0'*(2*8000*45))
    with p.expect_file_chooser() as picker:p.locator('#pulse-add-files').click()
    picker.value.set_files({'name':'QA - Ночь Paper.wav','mimeType':'audio/wav','buffer':data.getvalue()})
    p.locator('#libbody .row .meta b').first.click();p.wait_for_function("S.current?.s==='local'")
    title=p.evaluate('S.current.t');assert 'Ночь' in title and 'Paper' in title,title
    p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]');p.locator('#fpclose').click()
    other='en' if start=='ru' else 'ru'
    p.locator('#nav-more-btn').click();p.locator('#focus-more-settings').click();p.locator('#settabs [data-stab=look]').click()
    p.locator('#lang [data-v='+other+']').click()
    assert p.locator('html').get_attribute('lang')==other
    check_control_copy(p,other)
    # The appearance page title must update without closing and reopening Settings.
    assert p.locator('#setov-title').inner_text()==p.locator('#settabs [data-stab=look] [data-i18n]').inner_text()
    p.locator('#setov-close').click();p.locator('[data-nav=home]').click();check_shell(p,other)
    p.locator('#np-open' if mobile else '#expand').click();p.wait_for_selector('#fp[data-open=true]')
    en=other=='en'
    eq(p,'#fp-settings-btn','aria-label','Player Settings' if en else 'Настройки плеера')
    eq(p,'#fp-sp-btn','aria-label','Spatial audio' if en else 'Пространственный звук')
    eq(p,'[data-focus-fp=lyrics] span[data-i18n]','text','Lyrics' if en else 'Текст')
    eq(p,'.fpx-tt','text',title)
    if mobile:
        eq(p,'#mfp-tabs [data-pane=queue]','text','Queue' if en else 'Очередь')
    if shots:
        p.screenshot(path=str(shots/f'{width}-fullscreen-{other}.png'),animations='disabled')
    p.reload();p.wait_for_selector('html[data-focus-ready=true]',state='attached')
    assert p.locator('html').get_attribute('lang')==other
    check_shell(p,other)
    coverage=p.evaluate("""()=>{const keys=new Set(Array.from(document.querySelectorAll('[data-i18n],[data-i18n-title],[data-i18n-aria],[data-i18n-ph]')).flatMap(e=>['i18n','i18nTitle','i18nAria','i18nPh'].map(k=>e.dataset[k]).filter(Boolean)));return {missing:[...keys].filter(k=>!(k in I18N.ru)||!(k in I18N.en)),rom:Object.keys(I18N.ru).filter(k=>!(k in I18N.en)),eng:Object.keys(I18N.en).filter(k=>!(k in I18N.ru)),badEnglish:Object.keys(I18N.en).filter(k=>/[А-Яа-яЁё]/.test(I18N.en[k]))}}""")
    assert all(not x for x in coverage.values()),coverage
    assert not errors,errors
    print(width,height,start+'→'+other+' + restart: setup, Wave, colors, library, More/guest chat, settings, fullscreen and preserved track metadata PASS',flush=True)
    ctx.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'])
    for width,height,mobile in [(390,844,True),(1366,800,False)]:
        for start in ['ru','en']: run(browser,width,height,start,mobile)
    browser.close()
