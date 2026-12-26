"""Offline unit fixtures for actual-status and CDP request policy, no network/device."""
from native_offline_state import offline_state, packaged_http_allowed

EMPTY='NetworkProviders for:\n\nActive default network: none\nCurrent network preferences:\n\nCurrent Networks:\n\nStatus for known UIDs:\n\nNetwork Requests:\n  requested INTERNET and VALIDATED (not current)\n'
BASE=dict(airplane='1',wifi_status='Wifi is disabled\nWifi scanning is always available',connections=EMPTY,ipv4='local 127.0.0.0/8 dev lo table local\nunreachable default table 99',ipv6='unreachable default table 99',wifi_pref='2',data_pref='1')
assert offline_state(**BASE)['offline'], 'saved override/data prefs not live route'
for delta in ({'airplane':'0'},{'wifi_status':'Wifi is enabled'},{'wifi_status':'unknown'},{'connections':EMPTY.replace('network: none','network: 101')},{'connections':EMPTY.replace('Current Networks:\n','Current Networks:\n  NetworkAgentInfo{ INTERNET & VALIDATED }\n')},{'connections':EMPTY.replace('Current Networks:','Missing header:')},{'connections':EMPTY.replace('Active default network: none','Missing default:')},{'connections':EMPTY.split('Status for known UIDs:')[0]},{'ipv4':'default via 10.0.2.2 dev wlan0 table wlan0'},{'ipv6':'default dev eth0 table 101'},{'ipv4':'RTNETLINK answers: Operation not permitted'},{'ipv6':'unexpected route dump output'},{'ipv6':'0.0.0.0/0 dev wlan0 table 101'}):
    state=offline_state(**(BASE|delta));assert not state['offline'],state
for url in ('http://tauri.localhost/index.html','https://tauri.localhost/bundle/index.js','http://ipc.localhost/invoke','https://asset.localhost/test'):
    assert packaged_http_allowed(url)
for url in ('https://example.invalid/a','http://tauri.localhost.example.invalid/a','https://tauri.localhost@else.invalid/','http://else.invalid@tauri.localhost/','http://tauri.localhost:8000/a','http://127.0.0.1:8080/a','file:///etc/hosts','not a url'):
    assert not packaged_http_allowed(url),url
print('PASS native offline predicates: live manager/routing deny active or unknown, stale preferences diagnostic, exact local Tauri HTTP allowlist')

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
