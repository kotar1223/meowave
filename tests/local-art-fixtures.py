"""Generate original geometric raster artwork + two seconds of silence.
Developer fixture only. python tests/local-art-fixtures.py /temporary/directory
No third-party recordings or album artwork; nothing is fetched."""
import io,subprocess,sys
from pathlib import Path
from PIL import Image,ImageDraw
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
im=Image.new('RGB',(320,192),'#151518');draw=ImageDraw.Draw(im)
draw.rectangle((0,0,110,192),fill='#f64170');draw.rectangle((111,0,215,192),fill='#64efad');draw.rectangle((216,0,320,192),fill='#4869fa')
def encode(enc):
    b=io.BytesIO();im.save(b,enc);return b.getvalue()
png,jpg,webp=map(encode,('PNG','JPEG','WEBP'))
def synchsafe(n):return bytes((n>>21&127,n>>14&127,n>>7&127,n&127))
def apic(picture,mime='image/png',kind=3,encoding=0):
    desc=b'diagnostic\x00' if encoding==0 else 'QA'.encode('utf-16le')+b'\0\0'
    return bytes([encoding])+mime.encode()+b'\0'+bytes([kind])+desc+picture
def frame(kind,payload,v=3,flags=b'\0\0'):
    n=len(payload);return kind+(synchsafe(n) if v==4 else n.to_bytes(4,'big'))+flags+payload
def tag(frames,v=3,flags=0):return b'ID3'+bytes([v,0,flags])+synchsafe(len(frames))+frames
def ff(*args):return subprocess.check_output(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','2',*args,'pipe:1'])
mp3=ff('-c:a','libmp3lame','-b:a','32k','-id3v2_version','0','-f','mp3')
flac=ff('-c:a','flac','-f','flac')
def save(n,b): (out/n).write_bytes(b)
def flpic(payload,mime='image/png',w=320,h=192):
    u=lambda x:x.to_bytes(4,'big')
    return u(3)+u(len(mime))+mime.encode()+u(0)+u(w)+u(h)+u(24)+u(0)+u(len(payload))+payload
def fladd(data,picture):
    a=bytearray(data);p=4
    while p+4<=len(a):
        last=a[p]&128;n=int.from_bytes(a[p+1:p+4],'big')
        if last:
            a[p]&=127;p+=4+n
            a[p:p]=bytes([134])+len(picture).to_bytes(3,'big')+picture
            return bytes(a)
        p+=4+n
    raise ValueError('no FLAC metadata terminator')
save('Diagnostic - Stripes.mp3',tag(frame(b'APIC',apic(png)))+mp3)
save('Diagnostic - Front.flac',fladd(flac,flpic(jpg,'image/jpeg')))
save('v24.mp3',tag(frame(b'APIC',apic(webp,'image/webp',encoding=1),4),4)+mp3)
save('prefer-front.mp3',tag(frame(b'APIC',apic(png,kind=0))+frame(b'APIC',apic(jpg,'image/jpeg')))+mp3)
save('plain.mp3',mp3);save('plain.flac',flac)
save('truncated.mp3',tag(frame(b'APIC',apic(png)))[:22])
save('flags.mp3',tag(frame(b'APIC',apic(png)),flags=0x40)+mp3)
save('frameflags.mp3',tag(frame(b'APIC',apic(png),flags=b'\0\x80'))+mp3)
save('mismatch.mp3',tag(frame(b'APIC',apic(png,'image/jpeg')))+mp3)
save('remote.mp3',tag(frame(b'APIC',apic(b'https://invalid.invalid/x.png','-->')))+mp3)
save('badwidth.flac',fladd(flac,flpic(jpg,'image/jpeg',w=2147483647,h=1)))
save('corrupt.flac',flac[:24])
badpng=bytearray(png);badpng[16:20]=(10000).to_bytes(4,'big')
save('huge.png.mp3',tag(frame(b'APIC',apic(bytes(badpng))))+mp3)
print('original silent fixtures:',len(list(out.iterdir())))
