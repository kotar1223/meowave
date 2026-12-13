#!/usr/bin/env python3
"""Measure Linux RSS and PSS for a command started by this script.

Native: python3 scripts/memory-linux.py -- /path/to/Meowave
Browser: python3 scripts/memory-linux.py --dist dist --chromium /path/to/chromium
"""
import argparse
import collections
import http.server
import json
import os
from pathlib import Path
import statistics
import subprocess
import tempfile
import threading
import time

def tree(root):
    # Read only the kernel children lists of the command we started, never
    # enumerate /proc ourselves or inspect other processes' arguments.
    todo = [root]
    seen = set()
    while todo:
        pid = todo.pop()
        if pid in seen:
            continue
        seen.add(pid)
        try:
            tasks = list(Path(f"/proc/{pid}/task").iterdir())
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
        found = False
        for task in tasks:
            try:
                todo.extend(map(int, (task / "children").read_text().split()))
                found = True
            except (FileNotFoundError, ProcessLookupError, PermissionError):
                pass
        if not found:
            # Kernel builds without CONFIG_CHECKPOINT_RESTORE omit "children".
            # Request only PIDs of direct children of the known parent; no args.
            res = subprocess.run(["ps", "--no-headers", "-o", "pid=", "--ppid", str(pid)],
                                 check=False, capture_output=True, text=True)
            todo.extend(int(x) for x in res.stdout.split() if x.isdecimal())
    return seen

def sizes(pid):
    fields = {}
    try:
        for line in Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines():
            key, _, content = line.partition(":")
            if key in ("Rss", "Pss"):
                fields[key] = int(content.split()[0])
    except (OSError, ValueError):
        pass
    if "Rss" not in fields:
        try:
            pages = int(Path(f"/proc/{pid}/statm").read_text().split()[1])
            fields["Rss"] = pages * os.sysconf("SC_PAGE_SIZE") // 1024
        except (OSError, IndexError, ValueError):
            pass
    return fields

def sample(root, roles=None):
    roles = roles or {}
    rows = []
    for pid in sorted(tree(root)):
        mem = sizes(pid)
        if not mem:
            continue
        try:
            name = Path(f"/proc/{pid}/comm").read_text().strip()
        except OSError:
            continue
        # Linux comm is truncated at 15 bytes; PID plus parent remain available.
        rows.append({"pid": pid, "kind": "root" if pid == root else roles.get(pid, name), **mem})
    return {"count": len(rows), "rss_kib": sum(r["Rss"] for r in rows if "Rss" in r),
            "pss_kib": sum(r["Pss"] for r in rows) if rows and all("Pss" in r for r in rows) else None,
            "rows": rows}

def browser_options(a, temp):
    from functools import partial
    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, fmt, *vals):
            pass
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=a.dist))
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{httpd.server_port}"
    proc = subprocess.Popen([a.chromium, "--headless", "--no-sandbox", "--disable-gpu",
                              "--mute-audio", "--disable-background-networking", "--disable-sync",
                              "--disable-component-update", "--no-first-run",
                              "--no-default-browser-check",
                              "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                              "--window-size=1366,840",
                              f"--user-data-dir={temp}", "--remote-debugging-port=0",
                              "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def visit():
        from playwright.sync_api import sync_playwright
        target = Path(temp, "DevToolsActivePort")
        for _ in range(100):
            if target.is_file() and target.stat().st_size:
                break
            if proc.poll() is not None:
                raise RuntimeError("Chromium exited before testing")
            time.sleep(.1)
        p = sync_playwright().start()
        b = p.chromium.connect_over_cdp(f"http://127.0.0.1:{target.read_text().splitlines()[0]}")
        c = b.new_context(viewport={"width": 1366, "height": 840}, reduced_motion="reduce",
                          service_workers="block")
        c.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        page = c.new_page()
        page.add_init_script("localStorage.setItem('meowave',JSON.stringify({ob:true,lang:'ru',lite:true}));")
        page.goto(base + ("/" if a.scenario != "blank" else "/__blank__.html"))
        if a.scenario != "blank":
            page.wait_for_function("window.MWFX && window.MW_LEGACY_READY && typeof S!=='undefined'")
            if a.scenario == "artless-player":
                page.evaluate("openFP()")
            elif a.scenario == "art-player":
                page.evaluate("""() => {
                  const cf=fp;cf.dataset.bgMode="dynamic";openFP();cf.dataset.bgMode="dynamic";
                  MWFX.flow.setCover('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2264%22 height=%2264%22%3E%3Crect width=%2264%22 height=%2264%22 fill=%22purple%22/%3E%3C/svg%3E');
                }""")
        return p, page, b.new_browser_cdp_session()
    return proc, httpd, visit

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument("--scenario", choices=("home", "blank", "artless-player", "art-player"), default="home")
    parser.add_argument("--warmup", type=float, default=3)
    parser.add_argument("--samples", type=int, default=5)
    parser.add_argument("--interval", type=float, default=1)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    a = parser.parse_args()
    command = a.command[1:] if a.command[:1] == ["--"] else a.command
    if not ((a.dist and a.chromium and not command) or (command and not a.dist and not a.chromium)):
        parser.error("Provide --dist and --chromium, or -- COMMAND [ARG…].")
    if a.samples < 1 or a.warmup < 0 or a.interval < 0:
        parser.error("Samples must be positive; durations cannot be negative.")

    pw = httpd = page = cdp = None
    with tempfile.TemporaryDirectory(prefix="meowave-memory-") as temp:
        if command:
            proc = subprocess.Popen(command)
        else:
            proc, httpd, visit = browser_options(a, temp)
        try:
            if not command:
                pw, page, cdp = visit()
            time.sleep(a.warmup)
            samples = []
            for n in range(a.samples):
                if proc.poll() is not None:
                    raise RuntimeError(f"Child exited with {proc.returncode} before sample {n+1}")
                details = cdp.send("SystemInfo.getProcessInfo")["processInfo"] if cdp else []
                kinds = {x["id"]: x["type"] for x in details}
                samples.append(sample(proc.pid, kinds))
                if n + 1 < a.samples:
                    time.sleep(a.interval)
            result = {"mode": "native command" if command else "Chromium (not WebKitGTK)",
                      "scenario": a.scenario if not command else None,
                      "sample_count": len(samples),
                      "median_rss_mib": round(statistics.median(s["rss_kib"] for s in samples) / 1024, 2),
                      "median_pss_mib": (round(statistics.median(s["pss_kib"] for s in samples) / 1024, 2)
                                         if all(s["pss_kib"] is not None for s in samples) else None),
                      "process_counts": dict(collections.Counter(r["kind"] for r in samples[-1]["rows"])),
                      "last_sample": samples[-1]}
            roles = sorted({r["kind"] for s in samples for r in s["rows"]})
            def median_role(kind, field):
                groups = [[r[field] for r in s["rows"] if r["kind"] == kind and field in r] for s in samples]
                if field=="Pss" and any(len(g)!=sum(r["kind"] == kind for r in s["rows"]) for g,s in zip(groups,samples)):
                    return None
                return round(statistics.median(sum(g) for g in groups)/1024, 2)
            result["median_mib_by_role"] = {role:{"rss":median_role(role,"Rss"),"pss":median_role(role,"Pss")} for role in roles}
            if page and a.scenario != "blank":
                result["has_fp_flow"] = page.locator("canvas.fp-flow").count() > 0
            print(json.dumps(result, indent=2))
        finally:
            if page:
                page.context.close()
            if pw:
                pw.stop()
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(7)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
            if httpd:
                httpd.shutdown()

if __name__ == "__main__":
    main()
