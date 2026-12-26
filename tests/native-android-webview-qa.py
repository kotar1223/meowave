"""Offline native Android QA for the isolated x86_64 DEBUG app only.

Uses the actual installed Tauri Android WebView, actual native file chooser,
actual UI events and Android screenshots. Inputs are generated silent/diagnostic
PCM and original four-color artwork, never fetched music. No account login.
This is not a physical Samsung device test or a test of the arm64 preview APK.
"""
import argparse
import base64
import hashlib
import json
import math
import os
import re
import struct
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit
import wave
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path

import websocket
from native_offline_state import offline_state, packaged_http_allowed, emulator_scope_ok

P = argparse.ArgumentParser()
P.add_argument('--app-id', required=True)
P.add_argument('--dist', required=True, type=Path)
P.add_argument('--out', required=True, type=Path)
ARGS = P.parse_args()
APP = ARGS.app_id
OUT = ARGS.out
DIST = ARGS.dist.resolve()
assert APP == 'app.meowave.nativeqa', 'Refuse to test any other installed package'
assert DIST.is_dir()
OUT.mkdir(parents=True, exist_ok=True)
PORT = 9229
os.environ['NO_PROXY'] = '127.0.0.1,localhost'
os.environ['no_proxy'] = '127.0.0.1,localhost'
LOCAL_HTTP=urllib.request.build_opener(urllib.request.ProxyHandler({}))
report = {'app_id': APP, 'abi': 'x86_64', 'test_kind': 'actual native debug WebView on offline Android emulator', 'checks': [], 'cdp_input': {'touch_taps': 0, 'mouse_taps': 0}, 'cdp_http_policy': {'active_sessions': 0, 'local_allowed': 0, 'external_blocked': 0}, 'screenshots': [], 'screenshot_failures': [], 'onboarding': [], 'cdp_recovery': {'attempts': 0, 'same_target_recovered': 0}}


def adb(*args, binary=False, check=True, timeout=30):
    p = subprocess.run(['adb', *map(str, args)], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       check=check, timeout=timeout)
    return p.stdout if binary else p.stdout.decode('utf-8', 'replace').strip()


def verify(name, **details):
    report['checks'].append({'name': name, 'pass': True, **details})
    print('PASS', name, json.dumps(details, ensure_ascii=False), flush=True)


class NativeEvidenceError(Exception):
    """Terminal native evidence failure, never swallowed by polling."""


class CDPTransportTimeout(NativeEvidenceError):
    """A command may have been delivered. Never replay a mutating command."""


def adb_live():
    try:return adb('get-state',timeout=4)=='device'
    except (OSError,subprocess.SubprocessError):return False


def app_pids():
    try:return [p for p in adb('shell','pidof',APP,check=False,timeout=4).split() if p.isdigit()]
    except (OSError,subprocess.SubprocessError):return []


def png_bytes(data):
    return (len(data)>33 and data.startswith(b'\x89PNG\r\n\x1a\n') and data[12:16]==b'IHDR'
            and 0<int.from_bytes(data[16:20],'big')<=10000 and 0<int.from_bytes(data[20:24],'big')<=10000
            and data[-8:-4]==b'IEND')


def screenshot(name, required=True):
    # Independent ADB capture, never reliant on CDP or JS. Retry by saving
    # the emulator's screencap to its own temp file and adb pull, only while
    # ADB is responsive; no invented image or silently missing evidence.
    assert re.fullmatch(r'[A-Za-z0-9._-]+',name)
    path=OUT/(name+'.png'); failures=[]
    try:
        data=adb('exec-out','screencap','-p',binary=True,timeout=12)
        if not png_bytes(data):raise NativeEvidenceError('invalid screencap PNG')
        path.write_bytes(data);report['screenshots'].append({'file':path.name,'method':'adb-exec-out'});return True
    except (OSError,subprocess.SubprocessError,NativeEvidenceError) as e:
        failures.append(type(e).__name__)
    if adb_live():
        remote='/data/local/tmp/meowave-nativeqa-evidence.png'
        try:
            adb('shell','screencap','-p',remote,timeout=12)
            with tempfile.TemporaryDirectory(prefix='nativeqa-screencap-') as tmp:
                local=Path(tmp)/'frame.png';adb('pull',remote,local,timeout=12)
                data=local.read_bytes()
            if not png_bytes(data):raise NativeEvidenceError('invalid pulled screencap PNG')
            path.write_bytes(data);report['screenshots'].append({'file':path.name,'method':'adb-shell-pull'});return True
        except (OSError,subprocess.SubprocessError,NativeEvidenceError) as e:
            failures.append(type(e).__name__)
        finally:
            if adb_live():
                try:adb('shell','rm','-f',remote,check=False,timeout=4)
                except (OSError,subprocess.SubprocessError):pass
    else:failures.append('ADB-not-responsive')
    report['screenshot_failures'].append({'file':path.name,'categories':failures})
    print('FAIL native screencap', name, failures, flush=True)
    if required:raise NativeEvidenceError('Required actual ADB screencap unavailable: '+name)
    return False


def native_diagnostics(stage):
    # Only sanitized counts/status for the exact isolated QA app; never save
    # raw logcat, exception payload, UI XML, account record or external URL.
    facts={'stage':stage,'adb_responsive':adb_live(),'app_pids':[],'app_logcat':'unavailable','app_anr':'unknown'}
    if facts['adb_responsive']:
        facts['app_pids']=app_pids()
        logs=[]
        for pid in facts['app_pids']:
            try:logs.append(adb('logcat','-d','--pid='+pid,'-v','brief',check=True,timeout=8))
            except (OSError,subprocess.SubprocessError):pass
        if logs:
            lines='\n'.join(logs).lower().splitlines();facts['app_logcat']='sampled'
            facts['app_fatal_exception_lines']=sum('fatal exception' in line for line in lines)
            facts['app_uncaught_js_lines']=sum('uncaught' in line and ('chromium' in line or 'console' in line) for line in lines)
            facts['app_anr_log_lines']=sum('anr in' in line or 'application not responding' in line for line in lines)
        try:
            anr=adb('shell','dumpsys','activity','lastanr',check=True,timeout=8)
            facts['app_anr']='recorded' if APP in anr else 'not-recorded-in-lastanr'
        except (OSError,subprocess.SubprocessError):pass
    report.setdefault('native_diagnostics',[]).append(facts)
    print('native diagnostic',json.dumps(facts,ensure_ascii=False),flush=True)
    return facts


def wait_for(fn, label, timeout=25):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        try:
            if fn():
                return
        except (RuntimeError, ValueError, OSError, websocket.WebSocketException, subprocess.SubprocessError) as e:
            last = str(e)[:160]
        time.sleep(.25)
    raise AssertionError(f'Timeout: {label}' + (f' ({last})' if last else ''))


class CDP:
    def __init__(self, url, pid, target_id):
        self.pid=pid
        self.target_id=target_id
        self.exceptions = []
        self.log_errors = 0
        self.connect(url)

    def connect(self, url):
        self.ws = websocket.create_connection(url, timeout=16, suppress_origin=True)
        self.seq = 0
        self.policy_ids = set()
        self.call('Runtime.enable')
        self.call('Page.enable')
        try:
            self.call('Log.enable')
        except RuntimeError:
            pass
        # Request-stage interception; only internal Tauri protocol hosts are
        # allowed. Never continue an external HTTP(S) request, nor record its
        # URL or data. The verified Android offline state is the primary guard
        # before initial launch and native IPC; this is a WebView defense in depth.
        self.call('Fetch.enable', {'patterns':[{'urlPattern':'http://*','requestStage':'Request'}, {'urlPattern':'https://*','requestStage':'Request'}]})
        report['cdp_http_policy']['active_sessions'] += 1

    def handle_policy(self, params):
        request_id=params.get('requestId')
        if not request_id:
            raise RuntimeError('Malformed intercepted WebView request')
        allowed=packaged_http_allowed(str(params.get('request',{}).get('url','')))
        self.seq+=1
        ident=self.seq
        self.policy_ids.add(ident)
        if allowed:
            method='Fetch.continueRequest'; args={'requestId':request_id}
            report['cdp_http_policy']['local_allowed']+=1
        else:
            method='Fetch.failRequest'; args={'requestId':request_id,'errorReason':'BlockedByClient'}
            report['cdp_http_policy']['external_blocked']+=1
        try:self.ws.send(json.dumps({'id':ident,'method':method,'params':args}))
        except websocket.WebSocketTimeoutException as e:raise CDPTransportTimeout('CDP request-policy send timed out') from e

    def call(self, method, params=None):
        self.seq += 1
        ident = self.seq
        try:self.ws.send(json.dumps({'id': ident, 'method': method, 'params': params or {}}))
        except websocket.WebSocketTimeoutException as e:raise CDPTransportTimeout('CDP send timed out: '+method) from e
        while True:
            try:msg = json.loads(self.ws.recv())
            except websocket.WebSocketTimeoutException as e:raise CDPTransportTimeout('CDP response timed out: '+method) from e
            if msg.get('id') in self.policy_ids:
                self.policy_ids.remove(msg['id'])
                if 'error' in msg:
                    raise RuntimeError('WebView offline request policy command failed')
                continue
            if msg.get('method') == 'Fetch.requestPaused':
                self.handle_policy(msg.get('params',{}))
                continue
            if msg.get('id') == ident:
                if 'error' in msg:
                    raise RuntimeError(f'{method}: {msg["error"].get("message", "CDP error")}')
                return msg.get('result', {})
            if msg.get('method') == 'Runtime.exceptionThrown':
                detail = msg.get('params', {}).get('exceptionDetails', {})
                # Record error category + local filename, not a private stack,
                # account record, URI query, or payload.
                url = str(detail.get('url', '')).split('?', 1)[0].split('#', 1)[0]
                filename = url.rsplit('/', 1)[-1]
                ex = detail.get('exception', {})
                self.exceptions.append({'category': str(ex.get('className', detail.get('text','exception')))[:80],
                                        'file': filename[:80], 'line': detail.get('lineNumber', -1)})
            if msg.get('method') == 'Log.entryAdded' and msg.get('params', {}).get('entry', {}).get('level') == 'error':
                self.log_errors += 1

    def eval(self, expression):
        result = self.call('Runtime.evaluate', {'expression': expression, 'returnByValue': True, 'awaitPromise': True, 'allowUnsafeEvalBlockedByCSP': True})
        if 'exceptionDetails' in result:
            detail = result['exceptionDetails']
            raise RuntimeError('Runtime.evaluate: ' + detail.get('text', 'evaluation error'))
        return result.get('result', {}).get('value')

    def observe_onboarding(self, expression):
        # Only the fixed, read-only startup/onboarding expressions call this
        # API. Never replay arbitrary evaluate/IPC/touch/keyboard commands.
        if expression not in (CORE_OBSERVATION,ONBOARD_OBSERVATION):raise NativeEvidenceError('Reconnect observation not allowlisted')
        try:return self.eval(expression)
        except CDPTransportTimeout:
            if report['cdp_recovery']['attempts']>=1:raise
            report['cdp_recovery']['attempts']+=1
            screenshot('cdp-timeout-before-recovery',required=False)
            facts=native_diagnostics('onboarding-read-timeout')
            if not facts['adb_responsive'] or self.pid not in facts['app_pids']:
                raise NativeEvidenceError('ADB or original app PID unavailable after onboarding CDP timeout')
            assert_offline()
            # Disconnect the timed-out session, reconnect to the *same* live
            # package PID and target id, and reinstall the request policy.
            # No am start, Page.reload, navigation, or newly fabricated state.
            try:
                self.close()
                url,pid,target_id=find_live_target(self.pid,self.target_id,timeout=12)
                if pid!=self.pid or target_id!=self.target_id:raise NativeEvidenceError('Original WebView target changed')
                self.connect(url)
                report['cdp_recovery']['same_target_recovered']+=1
                verify('same live WebView CDP session recovered; policy re-enabled, no reload')
            except Exception as e:
                raise NativeEvidenceError('Same-target CDP recovery failed: '+type(e).__name__) from e
            return self.eval(expression)

    def wait(self, expression, timeout=25):
        wait_for(lambda: self.eval(f'Boolean({expression})'), expression[:160], timeout)

    def tap(self, selector):
        # Dispatch an actual page input event in the real Android WebView.
        sel = json.dumps(selector)
        self.eval(f'''(()=>{{const n=[...document.querySelectorAll({sel})].find(e=>e.getClientRects().length&&!e.disabled);if(n)n.scrollIntoView({{block:'nearest',inline:'nearest'}});return !!n}})()''')
        point = None
        def find():
            nonlocal point
            point = self.eval(f'''(()=>{{const n=[...document.querySelectorAll({sel})].find(e=>e.getClientRects().length&&!e.disabled);if(!n)return null;const r=n.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);const control=n.closest('button,a,[role=button]')||n;return r.width>0&&r.height>0&&hit&&(n.contains(hit)||control.contains(hit))?[x,y]:null}})()''')
            return point is not None
        wait_for(find, 'visible real target ' + selector, 12)
        x,y = point
        try:
            self.call('Input.dispatchTouchEvent', {'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
        except RuntimeError as e:
            # Fallback only if the first method is explicitly unsupported,
            # never after a delivered/possibly delivered touch or timeout.
            if not re.search(r'(?i)method not found|wasn.t found|unknown method|not supported',str(e)):raise
            self.call('Input.dispatchMouseEvent', {'type':'mousePressed','button':'left','clickCount':1,'x':x,'y':y})
            self.call('Input.dispatchMouseEvent', {'type':'mouseReleased','button':'left','clickCount':1,'x':x,'y':y})
            report['cdp_input']['mouse_taps'] += 1
        else:
            self.call('Input.dispatchTouchEvent', {'type':'touchEnd','touchPoints':[]})
            report['cdp_input']['touch_taps'] += 1

    def close(self):
        self.ws.close(timeout=1)


def assert_offline():
    # Two stable snapshots of actual manager status and both first-position
    # non-loopback OUTPUT DROP rules on the pinned disposable emulator. Do not
    # alter radio/firewall state after cage setup: prove it stayed intact.
    # Settings.Global preferences and virtual kernel routes are diagnostic;
    # never accept virtual default routes without both independently verified
    # hard cages. No connectivity probe is ever made.
    stable=0
    def status(*args):
        try:return adb('shell',*args,timeout=8)
        except (OSError,subprocess.SubprocessError):return 'error: status command failed'
    def exact_rule(tool):
        try:
            adb('shell',tool,'-w','5','-t','filter','-C','OUTPUT','!','-o','lo','-j','DROP',timeout=8)
            return True
        except (OSError,subprocess.SubprocessError):return False
    def no_network():
        nonlocal stable
        # Scope the root proof to the fresh API35 emulator selected by the
        # workflow. A failed adbd/root/scope command gives unknown and blocks.
        try: serial=adb('get-serialno',timeout=8)
        except (OSError,subprocess.SubprocessError):serial='unknown'
        disposable=emulator_scope_ok(serial=serial,abi=status('getprop','ro.product.cpu.abi'),
            sdk=status('getprop','ro.build.version.sdk'),build_type=status('getprop','ro.build.type'),
            debuggable=status('getprop','ro.debuggable'),qemu=status('getprop','ro.kernel.qemu'),
            boot_qemu=status('getprop','ro.boot.qemu'),root_uid=status('id','-u'))
        disposable=disposable and serial==os.environ.get('ANDROID_SERIAL')
        # Never pass --diag: that invokes connectivity diagnostics/probes.
        evidence=offline_state(
            airplane=status('settings','get','global','airplane_mode_on'),
            wifi_status=status('cmd','wifi','status'),
            connections=status('dumpsys','connectivity','--short'),
            ipv4=status('ip','-4','route','show','table','all'),
            ipv6=status('ip','-6','route','show','table','all'),
            disposable_root=disposable,
            ipv4_rules=status('iptables','-w','5','-t','filter','-S','OUTPUT'),
            ipv6_rules=status('ip6tables','-w','5','-t','filter','-S','OUTPUT'),
            ipv4_check=exact_rule('iptables'),ipv6_check=exact_rule('ip6tables'),
            wifi_pref=status('settings','get','global','wifi_on'),
            data_pref=status('settings','get','global','mobile_data'))
        report['offline_evidence']=evidence
        stable=stable+1 if evidence['offline'] else 0
        return stable>=2
    wait_for(no_network,'verified offline emulator scope, actual radios, no current/default network, and first IPv4/IPv6 non-loopback OUTPUT DROP cages',45)


def packaged_page_url(url):
    try:
        u=urlsplit(str(url))
        return (u.scheme in ('http','https') and u.hostname=='tauri.localhost' and packaged_http_allowed(str(url))) or (u.scheme=='tauri' and u.netloc=='localhost')
    except ValueError:return False


def find_live_target(expected_pid=None,expected_id=None,timeout=45):
    adb('forward','--remove',f'tcp:{PORT}',check=False,timeout=5)
    candidate=None
    def find():
        nonlocal candidate
        pids=app_pids()
        if expected_pid is not None:
            if expected_pid not in pids:raise NativeEvidenceError('Original app PID disappeared during reconnect')
            pids=[expected_pid]
        for pid in pids:
            pattern=f'webview_devtools_remote_{pid}'
            adb('forward',f'tcp:{PORT}',f'localabstract:{pattern}',timeout=5)
            for endpoint in (f'http://127.0.0.1:{PORT}/json/list',f'http://127.0.0.1:{PORT}/json'):
                try:
                    with LOCAL_HTTP.open(endpoint,timeout=3) as resp:targets=json.load(resp)
                    x=next((x for x in targets if x.get('type')=='page' and x.get('id') and x.get('webSocketDebuggerUrl') and packaged_page_url(x.get('url')) and (expected_id is None or x['id']==expected_id)),None)
                    if x:
                        url=re.sub(r'^ws://[^/]+',f'ws://127.0.0.1:{PORT}',x['webSocketDebuggerUrl'])
                        if not url.startswith(f'ws://127.0.0.1:{PORT}/'):raise NativeEvidenceError('Nonlocal DevTools target socket')
                        candidate=(url,pid,x['id']);return True
                except (OSError,ValueError):pass
        return False
    wait_for(find,'same live local WebView target' if expected_id else 'debug-only native Tauri WebView DevTools socket and app page',timeout)
    return candidate


def attach():
    return CDP(*find_live_target())


def launch():
    assert_offline()
    resolved=adb('shell','cmd','package','resolve-activity','--brief',APP)
    activity=next((line for line in reversed(resolved.splitlines()) if line.startswith(APP+'/')),None)
    assert activity, 'No launcher activity for QA package'
    adb('shell','am','start','-n',activity)
    return attach()


def produce_fixtures(folder):
    # Original diagnostic tone (no song) with alternating low-frequency energy.
    rate=22050; seconds=120
    signal=folder/'diagnostic.wav'
    with wave.open(str(signal),'wb') as w:
        w.setparams((1,2,rate,0,'NONE','not compressed'))
        pcm=bytearray()
        for i in range(rate*seconds):
            t=i/rate; burst=((t%0.75)<0.20)
            env=.50 if burst else .015
            y=env*(.8*math.sin(2*math.pi*85*t)+.18*math.sin(2*math.pi*230*t))
            pcm+=struct.pack('<h',int(30000*y))
        w.writeframes(pcm)
    # Original four-color raster, safe and small, without any real cover.
    w=h=320; colors=[(220,64,62),(42,181,125),(57,108,235),(229,169,56)]
    raw=bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):raw.extend(colors[2*(y>=h//2)+(x>=w//2)])
    def chunk(t,x):return struct.pack('>I',len(x))+t+x+struct.pack('>I',zlib.crc32(t+x)&0xffffffff)
    cover=folder/'cover.png'
    cover.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))
    mp3=folder/'Meowave QA - Prism.mp3'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(signal),'-i',str(cover),'-map','0:a','-map','1:v','-c:a','libmp3lame','-b:a','48k','-c:v','png','-id3v2_version','3','-metadata:s:v','title=Album cover','-metadata:s:v','comment=Cover (front)','-disposition:v','attached_pic',str(mp3)],check=True,timeout=60)
    quiet=folder/'Meowave QA - Silence.wav'
    with wave.open(str(quiet),'wb') as w:
        w.setparams((1,2,8000,0,'NONE','not compressed'));w.writeframes(bytes(8000*2*120))
    return [mp3,quiet]


def device_fixture(path):
    dest='/sdcard/Download/'+path.name
    adb('shell','mkdir','-p','/sdcard/Download')
    adb('push',path,dest,timeout=30)
    adb('shell','am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+dest,check=False)
    return dest


def dump_ui():
    adb('shell','uiautomator','dump','/sdcard/meowave-nativeqa-ui.xml',check=False,timeout=15)
    xml=adb('shell','cat','/sdcard/meowave-nativeqa-ui.xml',check=False)
    return ET.fromstring(xml).iter('node')


def tap_node(n):
    a=re.findall(r'\d+',n.attrib.get('bounds',''))
    if len(a)!=4:return False
    l,t,r,b=map(int,a)
    if r<=l or b<=t:return False
    adb('shell','input','tap',(l+r)//2,(t+b)//2)
    return True


def choose_file(c,path,count):
    # Actual Android DocumentsUI picker; do not inject File objects/URLs.
    c.tap('#pulse-add-files')
    end=time.monotonic()+50; picked=False; attempts=0
    stem=path.stem.lower();name=path.name.lower()
    while time.monotonic()<end:
        try:
            if c.eval(f"TRACKS.filter(x=>x.s==='local').length >= {count}"):
                return
        except (RuntimeError,websocket.WebSocketException):pass
        try:
            nodes=list(dump_ui())
        except (ET.ParseError,subprocess.SubprocessError):
            time.sleep(.5);continue
        labels=lambda n: (n.attrib.get('text','')+' '+n.attrib.get('content-desc','')).lower()
        # Actual test file by its unique generated basename, not another file.
        if not picked:
            n=next((n for n in nodes if name in labels(n) or stem in labels(n)),None)
            if n is not None and tap_node(n):picked=True;time.sleep(.5);continue
        if picked:
            confirm=next((n for n in nodes if labels(n).strip() in ('open','select','add','открыть','выбрать','добавить') and n.attrib.get('enabled')=='true'),None)
            if confirm is not None and tap_node(confirm):time.sleep(.5);continue
        else:
            downloads=next((n for n in nodes if labels(n).strip() in ('downloads','download','загрузки','скачанные файлы')),None)
            if downloads is not None and tap_node(downloads):time.sleep(.5);continue
            drawer=next((n for n in nodes if any(x in labels(n) for x in ('show roots','open navigation drawer','show navigation','показать корневые','открыть панель навигации'))),None)
            if drawer is not None and attempts<3 and tap_node(drawer):attempts+=1;time.sleep(.5);continue
        time.sleep(.6)
    screenshot('picker-failure')
    raise AssertionError('Native DocumentsUI could not select the generated fixture; no programmatic File fallback used')


def inspect_viewport(c):
    info=c.eval("""(()=>({mobile:document.documentElement.dataset.mobile,orient:document.documentElement.dataset.orient,
      view:document.documentElement.dataset.view,innerWidth,innerHeight,dpr:devicePixelRatio,
      scrollWidth:document.documentElement.scrollWidth,legacy:!!window.MW_LEGACY_READY,
      react:document.documentElement.dataset.focusReady,fallback:document.documentElement.dataset.focusFallback,
      native:!!(window.__TAURI__||window.__TAURI_INTERNALS__),
      reduce:matchMedia('(prefers-reduced-motion: reduce)').matches,
      memory:navigator.deviceMemory??null,cores:navigator.hardwareConcurrency??null,
      css:{has:CSS.supports('selector(:has(*))'),dvh:CSS.supports('height: 100dvh'),colorMix:CSS.supports('color: color-mix(in srgb, white 50%, black)')}
    }))()""")
    assert info['native'] and info['mobile']=='android' and info['legacy'] and info['react']=='true',info
    assert 260<=info['innerWidth']<=650 and info['scrollWidth']<=info['innerWidth']+1,info
    return info


# Fixed read-only observations, no synthetic step, hidden flag, or navigation.
CORE_OBSERVATION="""(()=>({legacy:!!window.MW_LEGACY_READY,react:document.documentElement.dataset.focusReady==='true',native:!!(window.__TAURI__||window.__TAURI_INTERNALS__)}))()"""
ONBOARD_OBSERVATION="""(()=>{const ob=document.getElementById('ob'),prog=document.getElementById('obprog'),active=ob?.querySelector('.obstep[data-on=true]'),app=document.getElementById('app'),pulse=document.querySelector('.mw-pulse-art');return{present:!!ob,hidden:!!ob?.hidden,step:ob?.dataset.step??null,active:active?.dataset.step??null,activePaintReady:!!(active?.getClientRects().length&&Number(getComputedStyle(active).opacity)>=.95),progress:prog?.getAttribute('aria-valuenow')??null,pulseMotion:pulse?.dataset.motion??null,appReady:app?.classList.contains('ready')??false,appAria:app?.getAttribute('aria-hidden')??null,handoff:app?.dataset.onboardingHandoff??null,appTransition:app?getComputedStyle(app).transitionDuration:null,mainAnimation:app?.querySelector('.main')?getComputedStyle(app.querySelector('.main')).animationName:null,linked:[...ob.querySelectorAll('#obsvc .ob-ok')].map(e=>e.closest('[data-id]')?.dataset.id),apple:ob.querySelector('#obsvc [data-id=am] .ob-svc-meta small')?.textContent??null}})()"""


def onboard_step(state):
    if not isinstance(state,dict) or state.get('present') is not True:raise NativeEvidenceError('Actual onboarding element absent')
    if state.get('hidden') is True:return None
    step=state.get('step');active=state.get('active');progress=state.get('progress')
    if step not in ('0','1','2','3','4') or active!=step or progress!=str(int(step)+1):
        raise NativeEvidenceError('Actual onboarding progress/active step inconsistent')
    return int(step)


def ready(c, stage):
    # Observe actual startup before touching onboarding; the first screenshot
    # proves the real screen independently even if a later CDP call times out.
    core=None
    def booted():
        nonlocal core
        core=c.observe_onboarding(CORE_OBSERVATION)
        return isinstance(core,dict) and all(core.get(k) is True for k in ('legacy','react','native'))
    wait_for(booted,'actual native legacy and React core ready',35)
    verify('actual WebView core/React initialized',stage=stage,**core)
    screenshot(stage+'-00-core-ready')
    state=None
    def initial_state():
        nonlocal state
        state=c.observe_onboarding(ONBOARD_OBSERVATION)
        try:onboard_step(state);return True
        except NativeEvidenceError:return False
    wait_for(initial_state,'consistent actual initial onboarding indicators',10)
    step=onboard_step(state)
    if stage=='boot' and step!=0:raise NativeEvidenceError('Fresh isolated app did not show actual onboarding step zero')
    if stage=='boot':
        assert state['pulseMotion']=='off' and state['appAria']=='true' and not state['appReady'],state
        verify('actual hidden onboarding shell has foreground Wave paused')
    if stage!='boot':
        if step is not None:raise NativeEvidenceError('Actual onboarding unexpectedly reopened on '+stage)
        verify('actual onboarding already hidden',stage=stage);return
    for n in range(5):
        if step is None:break
        before=step
        time.sleep(.35)
        c.tap('#obnext')
        changed=None
        def advanced():
            nonlocal changed
            changed=c.observe_onboarding(ONBOARD_OBSERVATION)
            try:after=onboard_step(changed)
            except NativeEvidenceError:
                # During the real transition the three DOM indicators can be
                # briefly asynchronous; wait for consistency, never tap again.
                return False
            return after is None or after!=before
        wait_for(advanced,'actual onboarding step after hit-tested tap',20)
        step=onboard_step(changed)
        valid=(step is None and before==4) or (step==before+1)
        if not valid:raise NativeEvidenceError('Unexpected actual onboarding step transition')
        report['onboarding'].append({'stage':stage,'from':before,'to':step,'hidden':step is None})
        if step is not None:
            # Native compositor can lag the synchronous DOM step change.
            # Record an actually settled visible step, never a synthetic jump.
            def settled():
                nonlocal changed
                changed=c.observe_onboarding(ONBOARD_OBSERVATION)
                return onboard_step(changed)==step and changed['activePaintReady'] is True
            wait_for(settled,'actual current onboarding step visible after transition',12)
            assert changed['pulseMotion']=='off' and changed['appAria']=='true' and not changed['appReady'],changed
        if step==2:
            assert changed['linked']==[] and changed['apple'] in ('Metadata search · no linked account','Поиск метаданных · без аккаунта'),changed
            verify('fresh offline onboarding has no falsely linked source, Apple is metadata search only')
        if step is None:
            assert changed['appReady'] and changed['appAria']=='false' and changed['handoff']=='static' and changed['appTransition']=='0s' and changed['mainAnimation']=='none',changed
            verify('actual mobile setup hidden before static app reveal')
        screenshot(f'{stage}-{n+1:02d}-onboarding-step')
        verify('actual onboarding step observed after touch',stage=stage,previous=before,next=step,hidden=step is None)
    if step is not None:raise NativeEvidenceError('Onboarding did not finish after actual step progression')


def ribbon_geometry(c):
    c.wait("document.querySelector('.mw-pulse-art')?.dataset.variant==='ribbon'",12)
    art=c.eval("""(()=>{const e=document.querySelector('.mw-pulse-art');return{style:e?.dataset.variant,roots:e?.querySelectorAll('svg').length,strands:e?.querySelectorAll('.mw-pulse-drift path[fill=none]').length,finite:[...e.querySelectorAll('.mw-pulse-drift path')].every(x=>x.getAttribute('d')?.startsWith('M')&&!/NaN|Infinity/.test(x.getAttribute('d')||'')),pointer:getComputedStyle(e).pointerEvents}})()""")
    assert art=={'style':'ribbon','roots':1,'strands':16,'finite':True,'pointer':'none'},art
    return art


def collection_geometry(c,layout):
    c.wait(f"document.getElementById('focus-collections')?.dataset.layout==={json.dumps(layout)}")
    result=c.eval("""(()=>{const e=document.getElementById('focus-collections');const b=document.getElementById('focus-collections-layout'),r=b.getBoundingClientRect();return{layout:e.dataset.layout,pressed:b.getAttribute('aria-pressed'),width:r.width,height:r.height,covers:[...e.querySelectorAll('.focus-collection-cover')].map(e=>{const r=e.getBoundingClientRect();return[r.width,r.height]}),rootFits:document.documentElement.scrollWidth<=innerWidth+1}})()""")
    assert result['pressed']==str(layout=='grid').lower() and result['width']>=43.5 and result['height']>=43.5,result
    assert result['rootFits'] and len(result['covers'])==4 and all(abs(w-h)<=1 and w>=40 for w,h in result['covers']),result
    return result


def mobile_player_header(c):
    # Both stacked narrow-phone and one-row layouts are valid. Assert actual
    # geometry and hit target, not a particular decorative arrangement.
    c.wait("document.getElementById('fpx-mobile-source')?.textContent.match(/^(My files|Мои файлы)$/i)&&document.getElementById('fpx-mobile-kicker')?.textContent.match(/^(Now playing|Сейчас играет)$/i)")
    c.wait("(()=>{const el=document.getElementById('fpclose'),r=el?.getBoundingClientRect();return !!r&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()",10)
    info=c.eval("""(()=>{const close=document.getElementById('fpclose'),context=document.getElementById('fpx-mobile-context'),cover=document.getElementById('fpx-cover'),a=close.getBoundingClientRect(),b=context.getBoundingClientRect(),d=cover.getBoundingClientRect(),source=document.getElementById('fpx-mobile-source'),state=document.getElementById('fpx-mobile-kicker');const hit=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);return{close:[a.left,a.top,a.right,a.bottom],context:[b.left,b.top,b.right,b.bottom],coverTop:d.top,nonoverlap:a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1,visible:b.width>0&&b.height>0&&b.left>=-1&&b.right<=innerWidth+1&&b.bottom<=d.top+1,labelsFit:source.clientWidth>0&&state.clientWidth>0&&source.scrollWidth<=source.clientWidth+1&&state.scrollWidth<=state.clientWidth+1,closeHit:!!hit&&close.contains(hit),close44:a.width>=43.5&&a.height>=43.5}})()""")
    assert info['nonoverlap'] and info['visible'] and info['labelsFit'] and info['closeHit'] and info['close44'],info
    return info


def verify_runtime_asset(c,rel):
    # Read only same-origin packaged UI files whose exact name is present in
    # the candidate dist tree. No remote URL and no media provider access.
    expected=(DIST/rel).read_bytes()
    result=c.eval(f'''(async()=>{{const u=new URL({json.dumps('./'+rel)},location.href);if(u.origin!==location.origin)throw Error('not packaged origin');const r=await fetch(u,{{cache:'no-store'}});if(!r.ok)throw Error('asset status '+r.status);const bytes=new Uint8Array(await r.arrayBuffer());let text='';for(let i=0;i<bytes.length;i+=16000)text+=String.fromCharCode(...bytes.slice(i,i+16000));return btoa(text)}})()''')
    actual=base64.b64decode(result,validate=True)
    assert hashlib.sha256(actual).digest()==hashlib.sha256(expected).digest(),f'Packaged runtime asset differs: {rel}'


c=None
try:
    # Workflow already disabled radios and installed both guest firewall cages.
    assert_offline()
    verify('actual emulator offline state and hard egress isolation before app start', **report['offline_evidence'])
    with tempfile.TemporaryDirectory(prefix='meowave-nativeqa-') as tmp:
        paths=produce_fixtures(Path(tmp))
        for p in paths:device_fixture(p)
        c=launch();ready(c,'boot')
        verify('actual native React initialization and viewport',**inspect_viewport(c));screenshot('01-wave-fresh')
        # DevTools attaches after the initial activity launch. Reload once
        # while attached to also observe startup exceptions in the real WebView.
        c.call('Page.reload',{'ignoreCache':False});ready(c,'observed-reload')
        verify('observed actual WebView reload boot',**inspect_viewport(c))
        # Verify a representative set of actual packaged resources as the
        # WebView resolves them; embedded ELF verification is a separate step.
        rels=[x for x in ['build-info.js','app.js','boot.js','ready.js','app.css','pulse-art.css','focus-mobile-next.css','focus-mobile-compat.css','pulse-mobile-motion.css','focus-r7-desktop.css','focus-r7-mobile.css'] if (DIST/x).is_file()]
        rels += [str(x.relative_to(DIST)) for x in sorted((DIST/'bundle').glob('*.js'))]
        for rel in rels:verify_runtime_asset(c,rel)
        verify('actual WebView packaged JS/CSS SHA256',files=len(rels))
        c.wait("window.MWBuildInfo?.kind==='native-qa'&&window.MWBuildInfo?.packageId==='app.meowave.nativeqa'")
        short=c.eval("window.MWBuildInfo.commit.slice(0,8)")
        assert re.fullmatch(r'[0-9a-f]{8}',short) and (not os.environ.get('GITHUB_SHA') or os.environ['GITHUB_SHA'].startswith(short))
        c.wait("document.querySelector('.mw-pulse-art')?.dataset.motion==='on'||matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.hasAttribute('data-lite')",12)
        idle=c.eval("""(()=>{const e=document.querySelector('.mw-pulse-art');return{motion:e?.dataset.motion,reason:e?.dataset.motionReason,energy:e?.dataset.energy,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches,lite:document.documentElement.hasAttribute('data-lite')}})()""")
        assert float(idle['energy'])==0,'Idle waveform must not simulate an audio beat'
        if not idle['reduce'] and not idle['lite']:
            assert idle['motion']=='on',idle
            # Sample actual idle decorative stroke, including weak-budget
            # mode. It is not labelled or treated as audio response.
            samples=[]
            for _ in range(7):
                samples.append(float(c.eval("getComputedStyle(document.querySelector('.mw-pulse-drift-1')).opacity")));time.sleep(.45)
            assert max(samples)-min(samples)>.025,('Idle Wave appears static',samples,idle)
            idle['decorative_opacity_delta']=round(max(samples)-min(samples),4)
        verify('honest idle decorative shimmer and zero fake beat',**idle)
        verify('native fresh Ribbon singleton finite unfilled strands',**ribbon_geometry(c))
        c.wait("document.documentElement.dataset.r7Motion==='off'||document.documentElement.dataset.r7Motion==='on'")
        assert c.eval("!matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.r7Motion==='off'")
        compact=collection_geometry(c,'compact')
        c.tap('#focus-collections-layout');grid=collection_geometry(c,'grid')
        assert grid['covers'][0][0]>compact['covers'][0][0]+15,(compact,grid)
        assert c.eval("localStorage.getItem('mw.focus.collections.layout.v1')==='grid'")
        verify('actual collection switch compact to larger square grid',compact=compact['covers'][0],grid=grid['covers'][0]);screenshot('01c-collection-grid')
        c.tap('#nav-more-btn');c.tap('#v-more [data-focus-nav=settings]');c.wait("document.querySelector('#setov')?.dataset.open==='true'")
        c.tap('#settabs [data-stab=about]')
        c.wait(f"document.getElementById('appver')?.textContent.includes({json.dumps(short)})&&document.getElementById('upd-btn')?.disabled",15)
        assert c.eval("!/(up to date|latest version|актуальная версия|последняя версия)/i.test(document.getElementById('upd-state')?.textContent||'')")
        verify('native QA commit identity and explicitly manual mobile updates',commit=short);screenshot('01b-about-preview-identity')
        c.tap('#setov-close');c.wait("document.querySelector('#setov')?.dataset.open==='false'")
        c.tap('[data-nav=library]')
        order=c.eval("Array.from(document.querySelectorAll('#libtabs [data-tab]')).map(x=>x.dataset.tab)")
        selected=c.eval("document.querySelector('#libtabs [aria-selected=true]')?.dataset.tab")
        assert order[0] in ('fav','pl') and selected in ('fav','pl'),(order,selected)
        verify('fresh Media puts Favorites/Playlists before Files',order=order,selected=selected);screenshot('02-media-fresh')
        c.tap('#libtabs [data-tab=loc]')
        for i,p in enumerate(paths):choose_file(c,p,i+1)
        c.wait("TRACKS.filter(x=>x.s==='local').length===2",15)
        c.wait("TRACKS.some(t=>t.s==='local'&&t.t==='Prism'&&window.MWLocalArt?.get(t)?.startsWith('blob:'))",20)
        tid=c.eval("String(TRACKS.find(t=>t.s==='local'&&t.t==='Prism').id)")
        c.tap(f'#libbody .row[data-track="{tid}"]')
        c.wait("S.current?.t==='Prism' && S.playing && !A.audio?.paused && A.audio.currentTime>.15",20)
        verify('actual native file picker, tagged artwork, local audio playback');screenshot('03-media-playing')
        # User reported the mini cover/title affordance as unclear on a phone.
        # Before the actual cover tap, retain only the isolated fixture's
        # transport identity/counters and its gallery object URL in memory.
        original=c.eval("""(()=>{window.qaArtAudio=A.audio;window.qaArtLoads=0;A.audio.addEventListener('loadstart',()=>qaArtLoads++);return{thumb:mwPresentationArt(S.current),id:S.current.id,src:A.audio.currentSrc,pos:A.audio.currentTime}})()""")
        c.tap('#np .art');c.wait("document.getElementById('fp')?.dataset.open==='true'");verify('actual native player top state and local source fit; close hitbox clear',**mobile_player_header(c))
        thumb=json.dumps(original['thumb'])
        # Observe the actual visible player paint, not a programmatically
        # substituted image. The application's own player requests high art.
        c.wait(f"(()=>{{const u=mwPlayerArt(S.current);return u!=={thumb}&&u.startsWith('blob:')&&document.querySelector('#fpx-cover .fpx-img:last-child')?.style.backgroundImage.includes(u)}})()",15)
        high=c.eval('mwPlayerArt(S.current)')
        dims=c.eval(f"""(async()=>{{const out=[];for(const u of [{thumb},{json.dumps(high)}]){{const img=new Image();img.src=u;await img.decode();out.push([img.naturalWidth,img.naturalHeight,(await (await fetch(u)).blob()).size])}}return out}})()""")
        assert dims[0][:2]==[160,160] and dims[1][:2]==[320,320] and dims[1][2]<=128*1024,dims
        after=c.eval("""(()=>({id:S.current.id,src:A.audio.currentSrc,pos:A.audio.currentTime,loads:qaArtLoads,same:A.audio===qaArtAudio,playing:S.playing,stored:Object.keys(localStorage).some(k=>localStorage.getItem(k)?.includes(mwPlayerArt(S.current)))}))()""")
        assert after['id']==original['id'] and after['src']==original['src'] and after['pos']>=original['pos'] and after['loads']==0 and after['same'] and after['playing'] and not after['stored'], 'Local player artwork replaced transport or was persisted'
        verify('actual WebView high-resolution local player art only, gallery unchanged/no transport restart',gallery=dims[0][:2],player=dims[1][:2],player_bytes=dims[1][2]);screenshot('03b-full-player-cover-tap')
        assert c.eval("S.playing&&S.current?.t==='Prism'")
        c.tap('#fpclose');c.wait("document.getElementById('fp')?.dataset.open==='false'");c.wait(f"mwPlayerArt(S.current)==={thumb}")
        assert c.eval(f"(async()=>{{try{{await fetch({json.dumps(high)});return false}}catch{{return true}}}})()"), 'High-resolution player URL remained accessible after closing'
        verify('actual player-only high resolution revoked on close')
        c.tap('#np .meta b');c.wait("document.getElementById('fp')?.dataset.open==='true'")
        c.tap('#fpclose');c.wait("document.getElementById('fp')?.dataset.open==='false'")
        verify('actual mini player cover and title open full player without changing playback')
        c.eval("document.getElementById('np-open').focus({preventScroll:true})")
        for kind in ['rawKeyDown','keyUp']:c.call('Input.dispatchKeyEvent',{'type':kind,'key':'Enter','code':'Enter','windowsVirtualKeyCode':13})
        c.wait("document.getElementById('fp')?.dataset.open==='true'&&document.activeElement?.id==='fpclose'",10)
        for kind in ['rawKeyDown','keyUp']:c.call('Input.dispatchKeyEvent',{'type':kind,'key':'Enter','code':'Enter','windowsVirtualKeyCode':13})
        c.wait("document.getElementById('fp')?.dataset.open==='false'&&document.activeElement?.id==='np-open'",10)
        verify('actual WebView keyboard open and close focus restoration')
        c.tap('[data-nav=search]')
        scope=c.eval("""(()=>{const e=document.getElementById('s-scope'),b=e?.querySelector('button');if(!e||!b||e.hidden)return{visible:false};e.scrollLeft=0;const r=e.getBoundingClientRect(),x=b.getBoundingClientRect();return{visible:true,left:x.left-r.left,width:x.width,pressed:e.querySelectorAll('[aria-pressed=true]').length}})()""")
        if scope['visible']:assert scope['left']>=-1 and scope['width']>=30 and scope['pressed']==1,scope
        c.tap('#q');c.call('Input.insertText',{'text':'Prism'})
        c.wait("document.getElementById('sres')?.textContent.includes('Prism')",15)
        assert c.eval("document.documentElement.dataset.orient==='port'")
        verify('real local Search and unclipped scope when available',**scope);screenshot('03c-native-search')
        adb('shell','input','keyevent','4',check=False)
        c.tap('[data-nav=home]');c.tap('#wv-tune');c.wait("document.querySelector('#wvs')?.dataset.open==='true'")
        c.tap('#wave-look-open');c.wait("!document.querySelector('#pulse-wave-settings-overlay')?.hidden")
        c.tap('[data-pulse-color=artwork]')
        c.tap('[data-pulse-style=lines]')
        c.wait("document.querySelector('.mw-pulse-art')?.dataset.variant==='lines' && document.querySelector('.mw-pulse-art')?.dataset.colorMode==='artwork'",12)
        # Read actual cover-derived values, not invented colors.
        c.wait("+(document.querySelector('.mw-pulse-art')?.dataset.paletteCount||0)>=2",10)
        screenshot('04-nested-wave-settings');c.tap('.pulse-look-done');c.tap('#wvs-x')
        c.wait("document.querySelector('#wvs')?.dataset.open==='false'")
        c.wait("document.querySelector('.mw-pulse-art')?.dataset.motion==='on'||matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.hasAttribute('data-lite')",10)
        motion=c.eval("""(()=>{const e=document.querySelector('.mw-pulse-art');return{motion:e?.dataset.motion,analysis:e?.dataset.analysis,meter:e?.dataset.meterSource,colors:e?.dataset.paletteCount,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches,lite:document.documentElement.hasAttribute('data-lite')}})()""")
        assert motion['motion']=='on' or motion['reduce'] or motion['lite'],motion
        if not motion['reduce'] and not motion['lite']:
            # The known diagnostic signal has alternating bass energy, so
            # this tests actual playback meter rather than fake beats.
            c.wait("+(document.querySelector('.mw-pulse-art')?.dataset.energy||0)>.05",10)
        verify('actual local cover palette and allowed motion/meter',**motion);screenshot('05-native-lines-artwork')
        c.tap('#wv-tune');c.tap('[data-wvk=mode][data-wvv=service]')
        c.wait("document.querySelector('#wvs-go')?.disabled&&document.querySelector('#wave-runtime-status')?.textContent.trim().length>0")
        assert c.eval("S.current?.s==='local'")
        verify('Service Wave honestly unavailable, no silent fallback');screenshot('06-service-unavailable')
        c.tap('[data-wvk=mode][data-wvv=meowave]');c.tap('#wave-source-local');c.tap('#wvs-go')
        c.wait("PLAYCTX.key==='wave'&&S.playing&&S.current?.s==='local'",15)
        verify('actual local Meowave Wave startup');screenshot('07-own-wave')
        c.tap('#nav-more-btn');c.tap('#focus-more-chats');c.wait("document.querySelector('#v-chats')?.dataset.commPanel==='true'",15)
        assert c.eval("S.playing && S.current?.s==='local'")
        verify('actual guest compact communications while local audio continues');screenshot('08-communication-guest')
        if c.eval("!!document.querySelector('#msgr-set')?.getClientRects().length"):
            c.tap('#msgr-set');c.wait("!!document.querySelector('.cs-dlg[role=dialog]')")
            pos=c.eval("""(()=>{const e=document.querySelector('.cs-dlg [data-preview]');if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{y:r.y, bottom:r.bottom,height:r.height,hit:!!hit&&e.contains(hit),vh:innerHeight}})()""")
            assert pos and pos['y']>=-1 and pos['bottom']<=pos['vh']+1 and pos['hit'],pos
            screenshot('08b-chat-privacy-footer');adb('shell','input','keyevent','4');c.wait("!document.querySelector('.cs-dlg[role=dialog]')?.getClientRects().length")
            verify('actual mobile chat privacy scroll/footer and native Back')
        else:verify('guest chat privacy unavailable without account (not simulated)')
        c.tap('#comm-close')
        c.tap('[data-nav=library]');c.tap('#libtabs [data-tab=pl]')
        c.wait("document.querySelector('#libtabs [data-tab=pl]')?.getAttribute('aria-selected')==='true'")
        # Stop/reopen; picker Blob media intentionally do not survive restart.
        report['uncaught_before_restart']=c.exceptions[:50]
        assert not c.exceptions,c.exceptions
        # App-PID-only native JS logcat count (never persist raw messages,
        # which may contain paths or app details). Test account is absent.
        pid=adb('shell','pidof',APP).split()[0]
        logs=adb('logcat','-d','--pid='+pid,'-v','brief',check=False)
        report['native_logcat_uncaught_count']=sum('uncaught' in line.lower() and ('chromium' in line.lower() or 'console' in line.lower()) for line in logs.splitlines())
        assert_offline()
        c.close();c=None;adb('shell','am','force-stop',APP);c=launch();ready(c,'process-restart')
        c.tap('[data-nav=library]')
        c.wait("document.querySelector('#libtabs [data-tab=pl]')?.getAttribute('aria-selected')==='true'",10)
        verify('explicit Media tab persisted across process restart');screenshot('09-native-restart')
        c.tap('[data-nav=home]');collection_geometry(c,'grid')
        verify('explicit collection grid persists across actual process restart')
        c.tap('#focus-collections-layout');collection_geometry(c,'compact')
        assert c.eval("localStorage.getItem('mw.focus.collections.layout.v1')==='compact'")
        c.tap('[data-nav=library]')
        adb('shell','wm','size','720x1280');adb('shell','wm','density','360');time.sleep(2)
        try:c.wait('innerWidth<=340',10)
        except (RuntimeError,AssertionError,websocket.WebSocketException):
            c.close();c=attach();ready(c,'resize-activity');c.wait('innerWidth<=340',10)
        info=inspect_viewport(c)
        assert info['innerWidth']<=340,info
        verify('actual 320dp-ish emulator viewport has no horizontal clipping',**info);screenshot('10-native-small')
        # Restart intentionally cleared the browser-local File reference;
        # import the same generated on-device fixture through DocumentsUI.
        c.tap('[data-nav=library]');c.tap('#libtabs [data-tab=loc]');choose_file(c,paths[0],1)
        c.wait("TRACKS.some(t=>t.s==='local'&&t.t==='Prism')",15)
        tid=c.eval("String(TRACKS.find(t=>t.s==='local'&&t.t==='Prism').id)")
        c.tap(f'#libbody .row[data-track="{tid}"]');c.wait("S.current?.t==='Prism'&&S.playing&&!A.audio?.paused",20)
        c.tap('#np .art');c.wait("document.getElementById('fp')?.dataset.open==='true'")
        verify('actual 320dp player header labels and close hitbox do not overlap',**mobile_player_header(c));screenshot('11-native-small-player')
        c.tap('#fpclose');c.wait("document.getElementById('fp')?.dataset.open==='false'")
        # Check exceptions observed after actual CDP attach. Initial native
        # launch and runtime/UI assertions are separate from this count.
        assert not c.exceptions, c.exceptions
        assert_offline()
        verify('actual emulator still offline with both hard egress cages after UI tests', **report['offline_evidence'])
        assert report['cdp_http_policy']['active_sessions']>=1, 'WebView request policy was not acknowledged'
        report['result']='pass';report['runtime_log_errors']=c.log_errors
except Exception as e:
    report['result']='failed';report['failure_category']=type(e).__name__;report['failure']=re.sub(r'https?://[^\s]+','<url>',str(e))[:300]
    # Intentionally independent of the WebView socket. Missing capture or
    # unresponsive adb is reported as evidence failure, never a successful UI.
    screenshot('failure',required=False)
    native_diagnostics('test-failure')
    raise
finally:
    if c:
        report['uncaught_exceptions']=c.exceptions[:50];report['runtime_log_errors']=c.log_errors
        try:c.close()
        except Exception:pass
    (OUT/'native-webview-report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
    try:adb('forward','--remove',f'tcp:{PORT}',check=False,timeout=5)
    except (OSError,subprocess.SubprocessError):pass
