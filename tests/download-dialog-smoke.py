#!/usr/bin/env python3
"""Offline Chromium smoke test. Run with:
MEOWAVE_CHROMIUM=/path/to/chromium python3 tests/download-dialog-smoke.py /path/to/dist
Requires Playwright for Python. No production service receives a request.
"""
import json
import mimetypes
import os
from pathlib import Path
import sys
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

root = Path(sys.argv[1] if len(sys.argv) > 1 else "dist").resolve()


def serve(route):
    parsed = urlparse(route.request.url)
    if parsed.hostname != "meowave.test":
        route.abort()
        return
    path = (root / parsed.path.lstrip("/")).resolve()
    if path == root:
        path = root / "index.html"
    if path.is_file() and path.is_relative_to(root):
        route.fulfill(path=path, content_type=mimetypes.guess_type(str(path))[0] or "application/octet-stream")
    else:
        route.fulfill(status=404, body="Test file not found")


with sync_playwright() as pw:
    chrome = os.environ.get("MEOWAVE_CHROMIUM")
    browser = pw.chromium.launch(
        executable_path=chrome, headless=True,
        args=["--disable-gpu", "--mute-audio", "--disable-background-networking"],
    )
    for size in [(1366, 840), (390, 844)]:
        ctx = browser.new_context(viewport=dict(zip(("width", "height"), size)), service_workers="block")
        ctx.route("**/*", serve)
        p = ctx.new_page()
        p.add_init_script('''
          localStorage.setItem("meowave",JSON.stringify({
            ob:true,lang:"en",lite:true
          }));
          window.downloadCalls=[];
          window.__TAURI__={
            core:{invoke:async (cmd,q)=>{
              switch(cmd){
                case "stream_info": return {port:18921};
                case "has_ffmpeg": return true;
                case "list_connected_services":return [];
                case "local_offline":return [{id:"local-fixture-file"}];
                case "api_search":return {tracks:[]};
                case "download_track":
                case "download_processed":
                  downloadCalls.push([cmd,q]);
                  return "/fixture/download."+q.output;
                default: return null;
              }
            }},
            event:{listen:async()=>()=>{}}
          };
        ''')
        p.goto("https://meowave.test/" + ("?mobile=1" if size[0] < 500 else ""))
        p.wait_for_function('window.MW_LEGACY_READY && typeof dlAskFormat === "function" && HAS_FFMPEG === true')
        p.evaluate("""()=>{
          S.dlDir="/fixture";S.dlAsk=false;S.dlPlay=true;S.quality="lossless";
          window.ymTrack={s:"ym",id:"a",t:"Fixture",a:"Artist",mode:"local"};
          window.ytTrack={s:"ytm",id:"b",t:"Test audio",a:"Artist",mode:"local"};
          window.openDownload=(track,fx=false)=>openCtx(25,60,track);
        }""")
        dialog = p.locator("#download-options")
        q = dialog.locator("[name=source-quality]")
        fmt = dialog.locator("[name=file-format]")
        rate = dialog.locator("[name=bitrate]")
        submit = dialog.locator("[data-dl-ok]")

        def open_track(var, action="dl"):
            p.evaluate("(name)=>openDownload(window[name])", var)
            p.locator(f'.ctx [data-ctx="{action}"]').click()
            dialog.wait_for(state="visible")

        open_track("ymTrack")
        assert q.input_value() == "2"
        assert fmt.input_value() == "original"
        assert not rate.is_visible()
        assert "FLAC" in dialog.locator("[data-dl-note]").inner_text()
        submit.click()
        p.wait_for_function("downloadCalls.length === 1 && offId(ymTrack) === 'local-fixture-file'")
        cmd, args = p.evaluate("downloadCalls[0]")
        assert cmd == "download_track" and args["quality"] == 2 and args["output"] == "original"
        # A low copy must not replace the live/native high quality choice.
        p.evaluate("""async()=>offRemember(ymTrack,"/fixture/low.mp3",0,"ym")""")
        assert p.evaluate("offMap().get('ym:a').quality") == 2

        open_track("ytTrack")
        assert q.input_value() == "1"
        assert q.locator("option[value='2']").count() == 0
        assert fmt.locator("option[value=flac]").count() == 0
        fmt.select_option("mp3")
        rate.select_option("320")
        submit.click()
        p.wait_for_function("downloadCalls.length === 2")
        cmd, args = p.evaluate("downloadCalls[1]")
        assert cmd == "download_track" and args["bitrate"] == 320 and args["output"] == "mp3"
        assert p.evaluate("offId(ytTrack)") is None

        open_track("ymTrack", "dlfx")
        assert fmt.locator("option[value=original]").count() == 0
        fmt.select_option("flac")
        assert not rate.is_visible()
        dialog.press("Escape")
        dialog.wait_for(state="hidden")
        assert p.evaluate("downloadCalls.length") == 2
        open_track("ymTrack", "dlfx")
        fmt.select_option("flac")
        submit.click()
        p.wait_for_function("downloadCalls.length === 3")
        cmd, args = p.evaluate("downloadCalls[2]")
        assert cmd == "download_processed" and args["quality"] == 2 and args["bitrate"] is None
        assert p.evaluate("offMap().get('ym:a').quality") == 2

        p.evaluate("HAS_FFMPEG=false")
        open_track("ytTrack")
        assert fmt.locator("option").count() == 1
        assert fmt.input_value() == "original"
        dialog.locator("[data-dl-cancel]").click()

        print(json.dumps({"viewport": size, "download_cases": "passed"}))
        ctx.close()
    browser.close()
