import { attachLocalArt,type LocalArt } from "./local-art-cache";
declare global { interface Window { MWLocalArt?:LocalArt<MwTrack>;mwPresentationArt?:(t?:MwTrack|null)=>string } }
declare function renderFP():void;
declare function focusPlayerRefresh():void;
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
  window.addEventListener("pagehide",e=>{if(!e.persisted){art.dispose();delete window.MWLocalArt;delete window.mwPresentationArt;}});
}
