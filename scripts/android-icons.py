#!/usr/bin/env python3
"""Generate Android legacy/adaptive/themed launcher resources from original layers.

The checked-in standalone foreground has already been laid out inside the
centered 66/108-dp safe area. Do not expand it to the full 108dp canvas.
The launcher determines adaptive masking; the layers are never pre-rounded.
Legacy icons (API <26) use correct per-density launcher dimensions.
Run: python scripts/android-icons.py
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageChops

DENSITIES = {"mdpi":48,"hdpi":72,"xhdpi":96,"xxhdpi":144,"xxxhdpi":192}
COLOR = (8,8,8,255)
R = Image.Resampling.LANCZOS

def shape_mask(size, round_):
    ss = 4
    y,x = np.mgrid[0:size*ss,0:size*ss].astype(float)
    c = (size*ss-1)/2
    half = size*ss*(.475 if round_ else .48)
    n = 2 if round_ else 5
    a = (abs((x-c)/half)**n+abs((y-c)/half)**n<=1)*255
    return Image.fromarray(a.astype("uint8"),"L").resize((size,size),R)

def write_android(root):
    root=Path(root)
    src=root/"scripts/assets/icon-foreground.png"
    out=root/"scripts/android-release/res"
    foreground=Image.open(src).convert("RGBA")
    if foreground.width != foreground.height:
        raise ValueError("Foreground source must be square")
    alpha=np.asarray(foreground)[...,3]
    y,x=np.where(alpha>64)
    r=np.hypot(x-(foreground.width-1)/2,y-(foreground.height-1)/2).max()/foreground.width
    if r >= 33/108:
        raise ValueError(f"Foreground violates adaptive safe area: {r:.4f}")
    # Legacy launcher artwork has glyph width comparable to the adaptive
    # foreground cropped by launcher masks, while providing transparent corners.
    crop=foreground.crop(foreground.getbbox())
    for density, size in DENSITIES.items():
        dest=out/f"mipmap-{density}"
        dest.mkdir(parents=True,exist_ok=True)
        a_size=size*9//4 # 108,162,216,324,432
        fg=foreground.resize((a_size,a_size),R)
        fg.save(dest/"ic_launcher_foreground.png",optimize=True)
        mono=Image.new("RGBA",fg.size,(255,255,255,0));mono.putalpha(fg.getchannel("A"))
        mono.save(dest/"ic_launcher_monochrome.png",optimize=True)
        Image.new("RGBA",fg.size,COLOR).save(dest/"ic_launcher_background.png",optimize=True)
        for kind,is_round in (("ic_launcher",False),("ic_launcher_round",True)):
            work=384 # antialias legacy artwork before rasterizing density
            legacy=Image.new("RGBA",(work,work),COLOR)
            k=work*.66/max(crop.size)
            glyph=crop.resize(tuple(max(1,round(t*k)) for t in crop.size),R)
            legacy.alpha_composite(glyph,((work-glyph.width)//2,(work-glyph.height)//2))
            legacy.putalpha(shape_mask(work,is_round))
            legacy.resize((size,size),R).save(dest/f"{kind}.png",optimize=True)
    for api in (26,33):
        folder=out/f"mipmap-anydpi-v{api}"
        folder.mkdir(parents=True,exist_ok=True)
        xml='<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@mipmap/ic_launcher_background" />\n  <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        if api>=33:xml+='  <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />\n'
        xml+='</adaptive-icon>\n'
        for name in ("ic_launcher","ic_launcher_round"):
            (folder/f"{name}.xml").write_text(xml,encoding="utf-8")

if __name__=="__main__":
    write_android(Path(__file__).resolve().parents[1])
