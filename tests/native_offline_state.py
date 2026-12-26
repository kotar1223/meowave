"""Pure, fail-closed predicates for the isolated Android native QA harness.
No device actions, network probes, account data or URLs in reported evidence.
The saved Settings.Global wifi_on/mobile_data values are diagnostic only;
actual Android manager status and verified first-position IPv4 AND IPv6
guest OUTPUT cages are authoritative. Virtual routes remain diagnostic, and
unknown route output is never accepted.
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


def emulator_scope_ok(*, serial: str, abi: str, sdk: str, build_type: str, debuggable: str, qemu: str, boot_qemu: str, root_uid: str) -> bool:
    """Only the pinned isolated API35 Google APIs-style x86 userdebug AVD."""
    return (re.fullmatch(r'emulator-[0-9]+',serial.strip()) is not None
            and abi.strip()=='x86_64' and sdk.strip()=='35'
            and build_type.strip() in ('userdebug','eng') and debuggable.strip()=='1'
            and '1' in (qemu.strip(),boot_qemu.strip()) and root_uid.strip()=='0')


def first_output_drop(rules: str, exact_check: bool) -> str:
    """An exact unrestricted non-loopback DROP must be the first OUTPUT rule.
    No ACCEPT/JUMP ahead of it, interface wildcard, subnet, UID, protocol,
    negated target, or extra condition. -C independently confirms existence.
    The built-in filter OUTPUT chain policy line must also be present.
    """
    if re.search(r'(?i)permission denied|not permitted|not found|invalid argument|cannot|error:',rules):
        return 'unknown'
    lines=[' '.join(line.split()) for line in rules.splitlines() if line.strip()]
    if not any(re.fullmatch(r'-P OUTPUT (?:ACCEPT|DROP)',line) for line in lines):
        return 'unknown'
    output=[line for line in lines if line=='-A OUTPUT' or line.startswith('-A OUTPUT ')]
    if not exact_check or not output:
        return 'missing'
    return 'drop-nonloopback-first' if output[0]=='-A OUTPUT ! -o lo -j DROP' else 'not-first-exact-drop'


def offline_state(*, airplane: str, wifi_status: str, connections: str, ipv4: str, ipv6: str, disposable_root: bool=False, ipv4_rules: str='', ipv6_rules: str='', ipv4_check: bool=False, ipv6_check: bool=False, wifi_pref: str='', data_pref: str='') -> dict:
    wifi=re.findall(r'(?im)^\s*Wi(?:-?Fi|fi) is (enabled|disabled)\s*$',wifi_status)
    default=re.findall(r'(?im)^\s*Active default network:\s*([^\r\n]+)\s*$',connections)
    wifi_state=wifi[0].lower() if len(wifi)==1 else 'unknown'
    default_state=('none' if default[0].strip().lower() in ('none','null','<none>','-1') else 'present') if len(default)==1 else 'unknown'
    result={'airplane':airplane.strip()=='1', 'wifi_actual':wifi_state,
            'default_network':default_state, 'current_networks':current_networks_status(connections),
            'ipv4_default_route':default_route_status(ipv4), 'ipv6_default_route':default_route_status(ipv6),
            'disposable_root_emulator':disposable_root,
            'ipv4_egress_cage':first_output_drop(ipv4_rules,ipv4_check),
            'ipv6_egress_cage':first_output_drop(ipv6_rules,ipv6_check),
            'wifi_saved_preference':wifi_pref.strip() if wifi_pref.strip() in ('0','1','2','3') else 'unknown',
            'mobile_data_saved_preference':data_pref.strip() if data_pref.strip() in ('0','1') else 'unknown'}
    result['hard_egress_isolation']=disposable_root and all(result[k]=='drop-nonloopback-first' for k in ('ipv4_egress_cage','ipv6_egress_cage'))
    # Emulator virtual routes can be present without an Android current/default
    # network. Never treat those routes as harmless without the independently
    # verified IPv4+IPv6 hard guest firewall cage, exact scope and actual radios.
    result['offline']=result['airplane'] and wifi_state=='disabled' and all(result[k]=='none' for k in ('default_network','current_networks')) and all(result[k] in ('none','present') for k in ('ipv4_default_route','ipv6_default_route')) and result['hard_egress_isolation']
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
