import { attachLocalArt,type LocalArt } from "./local-art-cache";
import {attachActiveCover} from "./active-local-cover";
import {readLocalPlayerArtwork} from "./local-art";
declare global { interface Window { MWLocalArt?:LocalArt<MwTrack>;mwPresentationArt?:(t?:MwTrack|null)=>string;mwPlayerArt?:(t?:MwTrack|null)=>string } }
declare function renderFP():void;
declare function fpxArt(tr:MwTrack|null|undefined,animate:boolean):void;
declare const renderOn:boolean;
declare function focusPlayerRefresh():void;
declare function adaptAccent(tr:MwTrack):void;
/** No account/sidebar/persistence media is changed: only local screen paint. */
export function mountLocalArt():void{
  if(window.MWLocalArt)return;
  const art=attachLocalArt<MwTrack>({present:tr=>TRACKS.includes(tr),changed:tracks=>{
    if(S.view==="library")renderLib();
    if(S.view==="home")window.MWDISC?.paintCollections();
    const keys=new Set(tracks.map(tr=>String(tr.id)));
    const affected=(tr:MwTrack|null|undefined)=>tr?.s==="local"&&keys.has(String(tr.id));
    const currentChanged=affected(S.current),queueChanged=queue.some(affected);
    if(!currentChanged&&!queueChanged)return;
    const playerOpen=document.getElementById("fp")?.dataset.open==="true";
    if(currentChanged){
      renderNP();
      if(playerOpen)renderFP();
      if(S.current&&!document.documentElement.hasAttribute("data-mobile"))adaptAccent(S.current);
      document.dispatchEvent(new Event("mw:pulsepalette"));
    }else{
      // Only presentation changed: don't reopen/reset the transport or force
      // full current-track/lyrics rendering for a queued item's thumbnail.
      focusPlayerRefresh();
    }
    if(playerOpen)renderFPBody();
    renderWaveHint();
  }});
  window.MWLocalArt=art;
  window.mwPresentationArt=tr=>art.get(tr)??tr?.art??"";
  const fp=document.getElementById("fp");
  const visible=()=>fp?.dataset.open==="true"&&!document.hidden&&(typeof renderOn!=="boolean"||renderOn);
  const present=(tr:MwTrack)=>tr.s==="local"&&tr.blob instanceof Blob&&TRACKS.some(t=>t.s==="local"&&String(t.id)===String(tr.id)&&t.blob===tr.blob);
  const current=(tr:MwTrack)=>S.current?.s==="local"&&String(S.current.id)===String(tr.id)&&S.current.blob===tr.blob;
  const high=attachActiveCover<MwTrack>({present,read:readLocalPlayerArtwork,changed:tr=>{
    // Repaint just the already-open cover; do not reset transport, lyrics,
    // queue, theme/palette or any of the gallery/desktop/sidebar artwork.
    if(visible()&&current(tr))fpxArt(S.current,false);
  }});
  window.mwPlayerArt=tr=>{
    const thumb=art.get(tr),fallback=thumb??tr?.art??"";
    if(!tr||!visible()||!current(tr)||!present(tr)){high.select(null);return fallback}
    const ready=high.get(tr);if(ready)return ready;
    // Only try the larger decode after a valid embedded thumbnail exists.
    // Malformed or absent art never starting a second parser/decoder job.
    if(thumb)high.select(tr);else high.select(null);
    return fallback
  };
  const onVisibility=()=>{if(!visible())high.select(null);else if(S.current)fpxArt(S.current,false)};
  const overlay=fp?new MutationObserver(onVisibility):null;if(fp&&overlay)overlay.observe(fp,{attributes:true,attributeFilter:["data-open"]});
  document.addEventListener("visibilitychange",onVisibility);window.addEventListener("mw:render-visibility",onVisibility);
  window.addEventListener("pagehide",e=>{if(!e.persisted){art.dispose();high.dispose();overlay?.disconnect();document.removeEventListener("visibilitychange",onVisibility);window.removeEventListener("mw:render-visibility",onVisibility);delete window.MWLocalArt;delete window.mwPresentationArt;delete window.mwPlayerArt;}});
}
