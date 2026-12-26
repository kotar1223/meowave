"""Offline unit fixtures for actual-status and CDP request policy, no network/device."""
from native_offline_state import offline_state, packaged_http_allowed, emulator_scope_ok, first_output_drop

EMPTY='NetworkProviders for:\n\nActive default network: none\nCurrent network preferences:\n\nCurrent Networks:\n\nStatus for known UIDs:\n\nNetwork Requests:\n  requested INTERNET and VALIDATED (not current)\n'
CAGE='-P OUTPUT ACCEPT\n-A OUTPUT ! -o lo -j DROP\n-A OUTPUT -j netd_OUTPUT\n'
SCOPE=dict(serial='emulator-5554',abi='x86_64',sdk='35',build_type='userdebug',debuggable='1',qemu='1',boot_qemu='',root_uid='0')
assert emulator_scope_ok(**SCOPE)
for delta in ({'serial':'physical-phone'},{'abi':'arm64-v8a'},{'sdk':'34'},{'build_type':'user'},{'debuggable':'0'},{'qemu':'0','boot_qemu':'0'},{'root_uid':'2000'}):
    assert not emulator_scope_ok(**(SCOPE|delta)),delta
BASE=dict(airplane='1',wifi_status='Wifi is disabled\nWifi scanning is always available',connections=EMPTY,ipv4='local 127.0.0.0/8 dev lo table local\nunreachable default table 99',ipv6='unreachable default table 99',wifi_pref='2',data_pref='1',disposable_root=True,ipv4_rules=CAGE,ipv6_rules=CAGE,ipv4_check=True,ipv6_check=True)
assert offline_state(**BASE)['offline'], 'saved override/data prefs not live route; both cages proven'
# Actual emulator managers can be offline while kernel virtual routes remain.
# Only accept them with both exact first rules and independent checks.
VIRTUAL=dict(ipv4='default via 10.0.2.2 dev wlan0 table wlan0',ipv6='default dev eth0 table 101')
state=offline_state(**(BASE|VIRTUAL));assert state['offline'] and state['hard_egress_isolation'] and state['ipv4_default_route']==state['ipv6_default_route']=='present',state
for delta in ({'airplane':'0'},{'wifi_status':'Wifi is enabled'},{'wifi_status':'unknown'},{'connections':EMPTY.replace('network: none','network: 101')},{'connections':EMPTY.replace('Current Networks:\n','Current Networks:\n  NetworkAgentInfo{ INTERNET & VALIDATED }\n')},{'connections':EMPTY.replace('Current Networks:','Missing header:')},{'connections':EMPTY.replace('Active default network: none','Missing default:')},{'connections':EMPTY.split('Status for known UIDs:')[0]},{'ipv4':'RTNETLINK answers: Operation not permitted'},{'ipv6':'unexpected route dump output'},{'disposable_root':False},{'ipv4_check':False},{'ipv6_check':False},{'ipv4_rules':'-P OUTPUT ACCEPT\n-A OUTPUT -j ACCEPT\n-A OUTPUT ! -o lo -j DROP'},{'ipv6_rules':'-P OUTPUT ACCEPT\n-A OUTPUT ! -o lo -d ::1/128 -j DROP'},{'ipv6_rules':'error: status command failed'},{'ipv4_rules':'-A OUTPUT ! -o lo -j DROP'},{'ipv4_rules':'-P OUTPUT ACCEPT\n-A OUTPUT ! -o lo+ -j DROP'},{'ipv6_rules':'-P OUTPUT ACCEPT\n-A OUTPUT ! -o lo -p tcp -j DROP'}):
    state=offline_state(**(BASE|delta));assert not state['offline'],state
for delta in ({'disposable_root':False},{'ipv4_check':False},{'ipv6_check':False},{'ipv4_rules':'-P OUTPUT ACCEPT\n-A OUTPUT -j ACCEPT\n-A OUTPUT ! -o lo -j DROP'}):
    assert not offline_state(**(BASE|VIRTUAL|delta))['offline'],delta
assert first_output_drop(CAGE,True)=='drop-nonloopback-first'
for url in ('http://tauri.localhost/index.html','https://tauri.localhost/bundle/index.js','http://ipc.localhost/invoke','https://asset.localhost/test'):
    assert packaged_http_allowed(url)
for url in ('https://example.invalid/a','http://tauri.localhost.example.invalid/a','https://tauri.localhost@else.invalid/','http://else.invalid@tauri.localhost/','http://tauri.localhost:8000/a','http://127.0.0.1:8080/a','file:///etc/hosts','not a url'):
    assert not packaged_http_allowed(url),url
print('PASS native offline predicates: live manager, exact isolated rooted emulator, first IPv4+IPv6 OUTPUT DROP ! -o lo checked independently, stale virtual routes allowed only with both cages, unknown/active fail-closed, exact local Tauri HTTP allowlist')

# Exercise the exact harness dispatch loop against a synthetic CDP transcript;
# no browser connection, real network request or internet probe. Confirm the
# blocked event cannot be continued, and allowed packaged resources can settle.
import ast,json,pathlib
class FakeSocket:
    def __init__(self):
        self.out=[]
        self.incoming=iter([
            {'method':'Fetch.requestPaused','params':{'requestId':'package','request':{'url':'http://tauri.localhost/ready.js'}}},
            {'method':'Fetch.requestPaused','params':{'requestId':'external','request':{'url':'https://example.invalid/synthetic'}}},
            {'id':2,'result':{}},{'id':3,'result':{}},{'id':1,'result':{'ok':True}},
        ])
    def send(self,message):self.out.append(json.loads(message))
    def recv(self):return json.dumps(next(self.incoming))
source=ast.parse(pathlib.Path(__file__).with_name('native-android-webview-qa.py').read_text())
cls=next(n for n in source.body if isinstance(n,ast.ClassDef) and n.name=='CDP')
policy_report={'cdp_http_policy':{'active_sessions':1,'local_allowed':0,'external_blocked':0}}
namespace={'json':json,'report':policy_report,'packaged_http_allowed':packaged_http_allowed}
exec(compile(ast.Module(body=[cls],type_ignores=[]),'native-android-webview-qa.py','exec'),namespace)
cdp=namespace['CDP'].__new__(namespace['CDP']);cdp.ws=FakeSocket();cdp.seq=0;cdp.policy_ids=set()
assert cdp.call('synthetic.command')=={'ok':True}
assert cdp.ws.out[1]=={'id':2,'method':'Fetch.continueRequest','params':{'requestId':'package'}}
assert cdp.ws.out[2]=={'id':3,'method':'Fetch.failRequest','params':{'requestId':'external','errorReason':'BlockedByClient'}}
assert not cdp.policy_ids and policy_report['cdp_http_policy']=={'active_sessions':1,'local_allowed':1,'external_blocked':1}
print('PASS exact CDP dispatch: approved internal request continued; external request failed, no network probe')

# Exact read-only onboarding parser and same-target recovery control flow.
# These are synthetic unit events, not native screenshots or native evidence.
from types import SimpleNamespace
names={'NativeEvidenceError','CDPTransportTimeout','CDP','png_bytes','onboard_step'}
selected=[]
for n in source.body:
 if isinstance(n,(ast.ClassDef,ast.FunctionDef)) and n.name in names:selected.append(n)
 if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in ('CORE_OBSERVATION','ONBOARD_OBSERVATION') for t in n.targets):selected.append(n)
ns={'json':json,'report':{},'packaged_http_allowed':packaged_http_allowed}
exec(compile(ast.Module(body=selected,type_ignores=[]),'native-android-webview-qa.py','exec'),ns)
error=ns['NativeEvidenceError'];timeout=ns['CDPTransportTimeout'];CD=ns['CDP'];obs=ns['ONBOARD_OBSERVATION'];core=ns['CORE_OBSERVATION']
for i in range(5):assert ns['onboard_step']({'present':True,'hidden':False,'step':str(i),'active':str(i),'progress':str(i+1)})==i
assert ns['onboard_step']({'present':True,'hidden':True}) is None
for bad in ({'present':False},{'present':True,'hidden':False,'step':'2','active':'1','progress':'3'},{'present':True,'hidden':False,'step':'4','active':'4','progress':'9'}):
 try:ns['onboard_step'](bad);raise AssertionError('inconsistent actual step accepted')
 except error:pass
assert not ns['png_bytes'](b'not PNG')
assert not ns['png_bytes'](b'\x89PNG\r\n\x1a\n'+bytes(50))

def make_case(valid_target=True,live=True):
    calls=[];ns['report']={'cdp_recovery':{'attempts':0,'same_target_recovered':0}}
    instance=CD.__new__(CD);instance.pid='123';instance.target_id='same';
    def evaluate(expression):
        calls.append(('eval',expression))
        if sum(x[0]=='eval' for x in calls)==1:raise timeout('first real read timeout')
        return {'present':True,'hidden':False,'step':'2','active':'2','progress':'3'}
    instance.eval=evaluate;instance.close=lambda:calls.append(('close',));instance.connect=lambda url:calls.append(('connect',url))
    ns['screenshot']=lambda name,required=False:calls.append(('screenshot',name))
    ns['native_diagnostics']=lambda stage:{'adb_responsive':live,'app_pids':['123'] if live else []}
    ns['assert_offline']=lambda:calls.append(('offline',))
    ns['find_live_target']=lambda pid,target,timeout:('ws://127.0.0.1/local','123','same' if valid_target else 'changed') if (pid,target,timeout)==('123','same',12) else (_ for _ in ()).throw(AssertionError('wrong target query'))
    ns['verify']=lambda *args,**kw:calls.append(('verify',))
    return instance,calls

c,calls=make_case();returned=c.observe_onboarding(obs);assert returned['step']=='2'
assert [x[0] for x in calls]==['eval','screenshot','offline','close','connect','verify','eval'],calls
assert ns['report']['cdp_recovery']=={'attempts':1,'same_target_recovered':1}
# Recovery budget is global for that QA run, and arbitrary mutating expressions
# are rejected before reaching evaluate. A timeout is not replayed for input.
c.eval=lambda expression:(_ for _ in ()).throw(timeout('second native read timeout'))
try:c.observe_onboarding(core);raise AssertionError('second reconnect accepted')
except timeout:pass
try:c.observe_onboarding('document.getElementById("obnext").click()');raise AssertionError('mutable observation accepted')
except error:pass
for opts in ({'valid_target':False},{'live':False}):
 c,calls=make_case(**opts)
 try:c.observe_onboarding(obs);raise AssertionError('changed/dead target accepted')
 except error:pass
 assert sum(x[0]=='eval' for x in calls)==1 and not any(x[0]=='connect' for x in calls),calls
c=CD.__new__(CD);c.eval=lambda expression:[10,20];sent=[]
def dispatch(method,params):
 sent.append((method,params['type']))
 if params['type']=='touchEnd':raise timeout('touch result unknown')
c.call=dispatch;ns['wait_for']=lambda fn,label,delay:fn();ns['report']={'cdp_input':{'touch_taps':0,'mouse_taps':0}}
try:c.tap('#obnext');raise AssertionError('timed out actual input replayed')
except timeout:pass
assert sent==[('Input.dispatchTouchEvent','touchStart'),('Input.dispatchTouchEvent','touchEnd')],sent
assert ns['report']['cdp_input']=={'touch_taps':0,'mouse_taps':0}
print('PASS native evidence control: real step parser, a single same-live-target read-only reconnect, changed/dead target fails, arbitrary evaluate and timed-out input never replayed')
