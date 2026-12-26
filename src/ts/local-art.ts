/** Read embedded covers ONLY from a local Blob supplied by the file picker.
 * No streams, URLs, audio decoding or external artwork requests. The returned
 * blob: URL belongs to the caller; revoke on removal/replacement. */
export const ART_LIMITS={tag:2*1024*1024,image:512*1024,pixels:4_194_304,edge:4096,thumb:160,out:32*1024,player:480,playerOut:128*1024} as const;
type Bytes=Uint8Array<ArrayBuffer>;
type Mime="image/jpeg"|"image/png"|"image/webp";
export interface EmbeddedArt {mime:Mime;bytes:Bytes;width:number;height:number}
const ascii=(b:Bytes,i:number,n:number)=>n<0||i<0||i+n>b.length||n>40?"":String.fromCharCode(...b.subarray(i,i+n));
const be=(b:Bytes,i:number)=>i<0||i+4>b.length?-1:(b[i]??0)*0x1000000+((b[i+1]??0)<<16)+((b[i+2]??0)<<8)+(b[i+3]??0);
const le=(b:Bytes,i:number,n:number)=>{if(i+n>b.length)return -1;let v=0;for(let j=n-1;j>=0;j--)v=v*256+(b[i+j]??0);return v;};
const sync=(b:Bytes,i:number)=>{if(i+4>b.length)return -1;let v=0;for(let j=0;j<4;j++){const c=b[i+j]??128;if(c>=128)return -1;v=v*128+c;}return v;};
const bounds=(w:number,h:number)=>w>0&&h>0&&w<=ART_LIMITS.edge&&h<=ART_LIMITS.edge&&w*h<=ART_LIMITS.pixels;
function dimensions(data:Bytes,mime:Mime):[number,number]|null {
  const b=data;
  if(mime==="image/png"){
    if(b.length<45||b[0]!==137||ascii(b,1,3)!=="PNG"||be(b,4)!==0x0d0a1a0a||be(b,8)!==13||ascii(b,12,4)!=="IHDR")return null;
    const w=be(b,16),h=be(b,20);if(!bounds(w,h))return null;
    let pos=8,found=false;
    for(let i=0;i<512&&pos+12<=b.length;i++){
      const n=be(b,pos),kind=ascii(b,pos+4,4);if(n<0||pos+12+n>b.length||["acTL","fcTL","fdAT"].includes(kind))return null;
      if(kind==="IDAT")found=true;
      pos+=12+n;if(kind==="IEND")return found&&n===0&&pos===b.length?[w,h]:null;
    }
  } else if(mime==="image/jpeg"){
    if(b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)return null;
    for(let pos=2,n=0;n<256&&pos+4<=b.length;n++){
      if(b[pos++]!==255)return null;
      while(b[pos]===255)pos++;
      const kind=b[pos++]??0,len=((b[pos]??0)<<8)+(b[pos+1]??0);
      if(kind===0xda||kind===0xd9||len<2||pos+len>b.length)return null;
      if([0xc0,0xc1,0xc2].includes(kind)){
        if(len<8)return null;
        const h=((b[pos+3]??0)<<8)+(b[pos+4]??0),w=((b[pos+5]??0)<<8)+(b[pos+6]??0);return bounds(w,h)?[w,h]:null;
      }
      pos+=len;
    }
  } else {
    if(ascii(b,0,4)!=="RIFF"||ascii(b,8,4)!=="WEBP"||le(b,4,4)!==b.length-8)return null;
    let ext:[number,number]|null=null,actual:[number,number]|null=null,offset=12;
    for(let i=0;i<64&&offset+8<=b.length;i++){
      const k=ascii(b,offset,4),n=le(b,offset+4,4),p=offset+8;
      if(n<0||p+n+(n%2)>b.length||k==="ANIM"||k==="ANMF")return null;
      if(k==="VP8X"){
        if(n!==10||ext||((b[p]??0)&2))return null;
        ext=[le(b,p+4,3)+1,le(b,p+7,3)+1];if(!bounds(...ext))return null;
      } else if(k==="VP8 "){
        if(actual||n<10||b[p+3]!==0x9d||b[p+4]!==1||b[p+5]!==0x2a)return null;
        actual=[le(b,p+6,2)&0x3fff,le(b,p+8,2)&0x3fff];
      } else if(k==="VP8L"){
        if(actual||n<5||b[p]!==0x2f)return null;
        const v=le(b,p+1,4);if((v>>>29)!==0)return null;
        actual=[(v&0x3fff)+1,((v>>>14)&0x3fff)+1];
      }
      offset=p+n+(n%2);
    }
    if(actual&&offset===b.length&&bounds(...actual)&&(!ext||(actual[0]===ext[0]&&actual[1]===ext[1])))return actual;
  }
  return null;
}
function checked(b:Bytes,mime:string):EmbeddedArt|null {
  if(b.length<12||b.length>ART_LIMITS.image||!(mime==="image/jpeg"||mime==="image/png"||mime==="image/webp"))return null;
  const dim=dimensions(b,mime);return dim?{mime,bytes:b,width:dim[0],height:dim[1]}:null;
}
type Candidate={prefer:boolean;art:EmbeddedArt};
function apic(b:Bytes):Candidate|null {
  const encoding=b[0]??255;if(encoding>3)return null;
  let p=1;while(p<b.length&&p<=30&&b[p]!==0)p++;
  if(b[p]!==0||p+2>=b.length)return null;
  const mime=ascii(b,1,p-1).toLowerCase(),type=b[p+1];p+=2;if(type!==0&&type!==3)return null;
  const step=encoding===1||encoding===2?2:1,limit=Math.min(p+16_384,b.length);
  for(;p+step<=limit;p+=step)if(b[p]===0&&(step===1||b[p+1]===0)){
    const art=checked(b.subarray(p+step),mime);return art?{art,prefer:type===3}:null;
  }
  return null;
}
function flacPicture(b:Bytes):Candidate|null {
  const type=be(b,0),m=be(b,4);
  if((type!==0&&type!==3)||m<1||m>30||8+m+4>b.length)return null;
  const mime=ascii(b,8,m).toLowerCase(),d=be(b,8+m);
  if(d<0||d>16_384)return null;
  const p=12+m+d;if(p+20>b.length)return null;
  const w=be(b,p),h=be(b,p+4),n=be(b,p+16);
  if((w!==0||h!==0)&&!bounds(w,h))return null;
  if(n<1||n>ART_LIMITS.image||p+20+n!==b.length)return null;
  const art=checked(b.subarray(p+20),mime);
  return art&&(!w||(w===art.width&&h===art.height))?{art,prefer:type===3}:null;
}
const read=async(blob:Blob,a:number,z:number):Promise<Bytes>=>new Uint8Array(await blob.slice(a,z).arrayBuffer());
/** Exposed for deterministic metadata-only regression tests. */
export async function inspectLocalArtwork(file:Blob):Promise<EmbeddedArt|null>{
  try{
    if(!(file instanceof Blob)||file.size<10)return null;
    const head=await read(file,0,10);let fallback:EmbeddedArt|null=null;
    if(ascii(head,0,3)==="ID3"){
      const v=head[3],n=sync(head,6);
      if((v!==3&&v!==4)||head[4]!==0||head[5]!==0||n<10||n>ART_LIMITS.tag||10+n>file.size)return null;
      const b=await read(file,10,10+n);let pos=0;
      for(let i=0;i<512&&pos+10<=b.length;i++){
        const id=ascii(b,pos,4);if(!id.charCodeAt(0))break;
        const len=v===4?sync(b,pos+4):be(b,pos+4);
        if(!/^[A-Z0-9]{4}$/.test(id)||len<0||pos+10+len>b.length)return null;
        if(id==="APIC"&&b[pos+8]===0&&b[pos+9]===0&&len<=ART_LIMITS.image+16500){
          const c=apic(b.subarray(pos+10,pos+10+len));if(c?.prefer)return c.art;fallback??=c?.art??null;
        }
        pos+=10+len;
      }
    } else if(ascii(head,0,4)==="fLaC"){
      let pos=4;
      for(let i=0;i<64&&pos+4<=file.size;i++){
        const h=await read(file,pos,pos+4),type=(h[0]??255)&127,last=((h[0]??0)&128)!==0;
        const n=((h[1]??0)<<16)+((h[2]??0)<<8)+(h[3]??0);pos+=4;
        if((i===0&&(type!==0||n!==34))||type===127||pos+n>file.size||pos+n>ART_LIMITS.tag)return null;
        if(type===6&&n<=ART_LIMITS.image+16500){
          const c=flacPicture(await read(file,pos,pos+n));if(c?.prefer)return c.art;fallback??=c?.art??null;
        }
        pos+=n;if(last)break;
      }
    }
    return fallback;
  }catch{return null;}
}
async function thumbnail(art:EmbeddedArt,player=false):Promise<string|null>{
  const url=URL.createObjectURL(new Blob([art.bytes],{type:art.mime})),im=new Image();
  try{
    const good=await new Promise<boolean>(resolve=>{
      let done=false;const finish=(v:boolean)=>{if(done)return;done=true;clearTimeout(timer);im.onload=null;im.onerror=null;resolve(v);};
      const timer=setTimeout(()=>finish(false),2500);im.onload=()=>finish(true);im.onerror=()=>finish(false);im.src=url;
    });
    if(!good||!bounds(im.naturalWidth,im.naturalHeight)||im.naturalWidth*im.naturalHeight!==art.width*art.height)return null;
    const edge=player?ART_LIMITS.player:ART_LIMITS.thumb,cap=player?ART_LIMITS.playerOut:ART_LIMITS.out;
    const s=Math.min(1,edge/Math.max(im.naturalWidth,im.naturalHeight));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(im.naturalWidth*s));canvas.height=Math.max(1,Math.round(im.naturalHeight*s));
    const c=canvas.getContext("2d",{alpha:false});if(!c)return null;
    c.fillStyle="#151518";c.fillRect(0,0,canvas.width,canvas.height);c.drawImage(im,0,0,canvas.width,canvas.height);
    const encode=(quality:number)=>new Promise<Blob|null>(resolve=>{
      let done=false;const finish=(v:Blob|null)=>{if(done)return;done=true;clearTimeout(timer);resolve(v)};
      const timer=setTimeout(()=>finish(null),2500);try{canvas.toBlob(finish,"image/jpeg",quality)}catch{finish(null)}
    });
    let out=await encode(player ? .86 : .76);
    // Never upscale the source, retain oversized JPEGs or change gallery
    // thumbnail limits. One bounded quality retry for the active cover.
    if(player&&out&&out.size>cap)out=await encode(.70);
    return out&&out.type==="image/jpeg"&&out.size<=cap?URL.createObjectURL(out):null;
  } finally {im.removeAttribute("src");URL.revokeObjectURL(url);}
}
export async function readLocalArtwork(file:Blob):Promise<string|null>{
  try{const item=await inspectLocalArtwork(file);return item?await thumbnail(item):null;}catch{return null;}
}
/** Full-player-only local presentation. Same strict metadata/image validation;
 * at most 480px/128KiB and no upscaling. Caller owns the ephemeral URL. */
export async function readLocalPlayerArtwork(file:Blob):Promise<string|null>{
 try{const item=await inspectLocalArtwork(file);return item?await thumbnail(item,true):null;}catch{return null;}
}
