"""Pure, fail-closed predicates for the isolated Android native QA harness.
No device actions, network probes, account data or URLs in reported evidence.
The saved Settings.Global wifi_on/mobile_data values are diagnostic only;
actual Android manager status and routing tables are authoritative.
"""
import re
import ipaddress
from urllib.parse import urlsplit


def current_networks_status(connections: str) -> str:
    """Examine only the current-agent block, never historical log/requests."""
    lines=connections.splitlines()
    headers=[i for i,line in enumerate(lines) if line.strip()=='Current Networks:']
    if len(headers)!=1:
        return 'unknown'
    i=headers[0]; indent=len(lines[i])-len(lines[i].lstrip())
    current=[]
    for line in lines[i+1:]:
        if not line.strip():
            continue
        if len(line)-len(line.lstrip())<=indent:
            # AOSP next heading is a separate section; no network request or
            # historical connectivity log contributes to current-agent state.
            return 'none' if not current or current in (['none'],['None'],['No networks']) else 'present'
        current.append(line.strip())
    # EOF with no next section is ambiguous, not a proof of empty output.
    return 'unknown'


def default_route_status(routes: str) -> str:
    """No usable kernel default route. Reject unknown/error text conservatively."""
    if re.search(r'(?i)permission denied|not permitted|not found|invalid argument|cannot|error:', routes):
        return 'unknown'
    for line in routes.splitlines():
        line=line.strip()
        if not line:
            continue
        # Terminal negative routes are not usable. Everything else named
        # default or /0 is considered a possible route, even with no gateway.
        if re.match(r'^(?:unreachable|prohibit|blackhole|throw)\s+(?:default|0\.0\.0\.0/0|::/0)(?:\s|$)',line):
            continue
        if re.match(r'^(?:(?:unicast|local|broadcast|multicast)\s+)?(?:default|0\.0\.0\.0/0|::/0)(?:\s|$)',line):
            return 'present'
        # Every other nonempty line must actually be an iproute route. An
        # unfamiliar printed message cannot be silently interpreted as none.
        fields=line.split()
        first=fields[1] if len(fields)>1 and fields[0] in ('unicast','local','broadcast','multicast','unreachable','prohibit','blackhole','throw','nat','anycast') else fields[0]
        try: ipaddress.ip_network(first,strict=False)
        except ValueError: return 'unknown'
    return 'none'


def offline_state(*, airplane: str, wifi_status: str, connections: str, ipv4: str, ipv6: str, wifi_pref: str='', data_pref: str='') -> dict:
    wifi=re.findall(r'(?im)^\s*Wi(?:-?Fi|fi) is (enabled|disabled)\s*$',wifi_status)
    default=re.findall(r'(?im)^\s*Active default network:\s*([^\r\n]+)\s*$',connections)
    wifi_state=wifi[0].lower() if len(wifi)==1 else 'unknown'
    default_state=('none' if default[0].strip().lower() in ('none','null','<none>','-1') else 'present') if len(default)==1 else 'unknown'
    result={'airplane':airplane.strip()=='1', 'wifi_actual':wifi_state,
            'default_network':default_state, 'current_networks':current_networks_status(connections),
            'ipv4_default_route':default_route_status(ipv4), 'ipv6_default_route':default_route_status(ipv6),
            'wifi_saved_preference':wifi_pref.strip() if wifi_pref.strip() in ('0','1','2','3') else 'unknown',
            'mobile_data_saved_preference':data_pref.strip() if data_pref.strip() in ('0','1') else 'unknown'}
    result['offline']=result['airplane'] and wifi_state=='disabled' and all(result[k]=='none' for k in ('default_network','current_networks','ipv4_default_route','ipv6_default_route'))
    return result


def packaged_http_allowed(url: str) -> bool:
    """Only exact Tauri local protocol hosts in HTTP translation, not internet."""
    try:
        parsed=urlsplit(url)
        return (parsed.scheme in ('http','https') and parsed.hostname in ('tauri.localhost','ipc.localhost','asset.localhost')
                and parsed.username is None and parsed.password is None
                and parsed.port in (None,80 if parsed.scheme=='http' else 443))
    except (ValueError,TypeError):
        return False
