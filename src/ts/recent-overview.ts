import "./recent-overview.css";
import { localHistoryOverview, recentLocalReplay, type RecentFilter, type RecentRange } from "./recent-history";

interface Bridge {
  release: ()=>void;
  render: (root: HTMLElement, history: readonly MwHistoryEntry[], locale: string,
    renderRows: (items:MwHistoryEntry[])=>string, availableLocal: ()=>MwTrack[],
    replayLocal: (tracks: MwTrack[], contextName: string)=>void)=>void;
}
declare global { interface Window { MWRecentOverview?: Bridge } }

const copy={
  ru:{
    title:"Недавно открыто",privacy:"На устройстве",
    about:"До 50 разных треков. Повторы и время не считаются.",
    periods:"Период", all:"Всё", week:"7 дней", month:"30 дней",
    tracks:"Треки", credits:"Артисты¹", local:"Мои файлы",
    creditsHint:"¹ Разные подписи исполнителей.",
    search:"Поиск в недавнем", placeholder:"Трек, артист, альбом",
    files:"Только мои файлы", reset:"Сбросить фильтры", found:"Найдено",
    replay:"Слушать найденные файлы", replayTitle:"Создать очередь из найденных файлов, доступных в Моих файлах",
    context:"Мои недавние файлы",
    empty:"Пока нет недавних треков",emptyHint:"Здесь появятся треки, которые вы открывали.",
    miss:"Ничего не найдено", missHint:"Измените период или запрос.",
  },
  en:{
    title:"Recently opened",privacy:"On-device",
    about:"Last 50 distinct tracks opened; no play counts or listening time.",
    periods:"Period",all:"All",week:"7 days",month:"30 days",
    tracks:"Tracks",credits:"Credits¹",local:"My files",
    creditsHint:"¹ Distinct saved artist credits.",
    search:"Search recent tracks",placeholder:"Track, artist, album",
    files:"My files only",reset:"Reset filters",found:"Found",
    replay:"Play matching files",replayTitle:"Create a queue of matching files available in My files",
    context:"My recent files",
    empty:"No recent tracks yet",emptyHint:"Tracks you open will appear here.",
    miss:"No matches",missHint:"Try another period or search.",
  }
};
const filter:RecentFilter={range:"all",query:"",localOnly:false};
interface Panel {
  shell:HTMLElement;
  locale:"en"|"ru";
  count:HTMLElement;
  stats:[HTMLElement,HTMLElement,HTMLElement];
  list:HTMLElement;
  listSignature:string|null;
  reset:HTMLButtonElement;
  replay:HTMLButtonElement;
  search:HTMLInputElement;
  local:HTMLInputElement;
  periods:Map<RecentRange,HTMLButtonElement>;
  history:readonly MwHistoryEntry[];
  renderRows:(items:MwHistoryEntry[])=>string;
  availableLocal:()=>MwTrack[];
  replayLocal:(tracks:MwTrack[],contextName:string)=>void;
  replayTracks:MwTrack[];
}
let panel:Panel|undefined;
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text=""):HTMLElementTagNameMap[K]=>{
  const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;
};
const controls=()=>Boolean(filter.query||filter.localOnly||filter.range!=="all");

type RowFocus={id:string;source:string;action:"favorite"|"menu"|"artist"|"play";artist?:string;ordinal?:number};
function rememberRowFocus(p:Panel,active:Element|null):RowFocus|null{
  if(!(active instanceof HTMLElement)||!p.list.contains(active))return null;
  const row=active.closest<HTMLElement>(".row[data-track][data-svc]");
  if(!row||row.dataset.track===undefined||row.dataset.svc===undefined)return null;
  const id=row.dataset.track,source=row.dataset.svc;
  if(active.matches("button[data-row-play]"))return {id,source,action:"play"};
  if(active.matches("button[data-fav]"))return {id,source,action:"favorite"};
  if(active.matches("button.pulse-row-menu"))return {id,source,action:"menu"};
  if(active.matches("[data-art-link]")){
    const artist=active.dataset.artLink;
    const matches=Array.from(row.querySelectorAll<HTMLElement>("[data-art-link]")).filter(n=>n.dataset.artLink===artist);
    return {id,source,action:"artist",artist,ordinal:matches.indexOf(active)};
  }
  return null;
}
function restoreRowFocus(p:Panel,focus:RowFocus|null){
  let target:HTMLElement|undefined|null;
  if(focus){
    // Compare the DOM data instead of interpolating user-controlled IDs into a selector.
    const row=Array.from(p.list.querySelectorAll<HTMLElement>(".row[data-track][data-svc]"))
      .find(node=>node.dataset.track===focus.id&&node.dataset.svc===focus.source);
    if(focus.action==="play")target=row?.querySelector<HTMLElement>("button[data-row-play]");
    else if(focus.action==="favorite")target=row?.querySelector<HTMLElement>("button[data-fav]");
    else if(focus.action==="menu")target=row?.querySelector<HTMLElement>("button.pulse-row-menu");
    else if(row)target=Array.from(row.querySelectorAll<HTMLElement>("[data-art-link]"))
      .filter(n=>n.dataset.artLink===focus.artist)[focus.ordinal??0];
  }
  // Focus the replacement only when a previously focused result lost its DOM.
  // If that exact action disappeared (filtered/removed), return to search rather
  // than the body or a same-index action on a different track.
  if(target&&target.getClientRects().length){
    target.focus({preventScroll:true});
    if(document.activeElement===target){target.scrollIntoView({block:"nearest",inline:"nearest"});return;}
  }
  p.search.focus();
}
function paint(p:Panel){
  const words=copy[p.locale];
  const active=document.activeElement,wasInRows=!!active&&p.list.contains(active),
    focusedRow=rememberRowFocus(p,active);
  const wasReplay=active===p.replay,wasReset=active===p.reset;
  const view=localHistoryOverview(p.history,filter);
  p.stats[0].textContent=String(view.rangeCount);
  p.stats[1].textContent=String(view.artistCredits);
  p.stats[2].textContent=String(view.localCount);
  p.count.textContent=words.found+": "+view.results.length+" / "+view.rangeCount;
  p.reset.disabled=!controls();
  p.reset.hidden=!controls();
  for(const [range,button] of p.periods)button.setAttribute("aria-pressed",String(filter.range===range));
  // Canonical row rendering keeps all existing row/artist/favourite/menu actions.
  // Browsing filters never alter the current playback schedule or history.
  // Recent is bounded to 50 distinct rows: the legacy progressive renderer
  // emits static rows (its paging threshold is 60). Identical markup can be
  // retained without creating any dormant page tokens or remounting controls.
  const signature=view.results.length?"rows:"+p.renderRows(view.results):"empty:"+Boolean(view.total);
  if(signature!==p.listSignature){
    p.listSignature=signature;
    if(view.results.length)p.list.innerHTML=signature.slice(5);
    else{
      const miss=el("div","mw-recent-empty");
      miss.append(el("strong","",view.total?words.miss:words.empty),
        el("p","",view.total?words.missHint:words.emptyHint));
      p.list.replaceChildren(miss);
    }
    if(wasInRows)restoreRowFocus(p,focusedRow);
  }
  p.replayTracks=recentLocalReplay(view.results,p.availableLocal(),()=>true);
  p.replay.disabled=!p.replayTracks.length;
  p.replay.hidden=!p.replayTracks.length;
  if((wasReplay&&p.replay.hidden)||(wasReset&&p.reset.hidden))p.search.focus();
}
function makePanel(locale:"en"|"ru"):Panel{
  const c=copy[locale];
  const shell=el("section","mw-recent");shell.setAttribute("aria-labelledby","mw-recent-heading");
  const heading=el("div","mw-recent-head");
  const h=el("h3","",c.title);h.id="mw-recent-heading";
  const privacy=el("span","mw-recent-private",c.privacy);
  heading.append(h,privacy,el("p","mw-recent-notice",c.about));
  const metrics=el("dl","mw-recent-metrics");
  const stat=(label:string)=>{
    const holder=el("div","mw-recent-stat");
    const value=el("dd","","0"),heading=el("dt","",label);
    holder.append(heading,value);metrics.append(holder);return value;
  };
  const tracks=stat(c.tracks),artists=stat(c.credits),files=stat(c.local);
  artists.parentElement?.setAttribute("title",c.creditsHint);
  const creditNote=el("p","mw-recent-footnote",c.creditsHint);
  const periods=el("div","mw-recent-periods");
  periods.setAttribute("role","group");periods.setAttribute("aria-label",c.periods);
  const choices=new Map<RecentRange,HTMLButtonElement>();
  for(const [range,label] of [["all",c.all],[7,c.week],[30,c.month]] as const){
    const button=el("button","mw-recent-pill",label);button.type="button";
    periods.append(button);choices.set(range,button);
  }
  const filterRow=el("div","mw-recent-filter-row");
  const searchLabel=el("label","mw-recent-search-label");
  const caption=el("span","mw-recent-sr",c.search);
  const input=el("input","mw-recent-search");input.type="search";
  input.placeholder=c.placeholder;input.value=filter.query;input.maxLength=160;
  input.autocomplete="off";input.spellcheck=false;
  searchLabel.append(caption,input);
  const localLabel=el("label","mw-recent-local");
  const local=el("input");local.type="checkbox";local.checked=filter.localOnly;
  localLabel.append(local,el("span","",c.files));
  filterRow.append(searchLabel,localLabel);
  const resultsBar=el("div","mw-recent-results-head");
  const count=el("output","mw-recent-count");count.setAttribute("aria-live","polite");count.setAttribute("aria-atomic","true");
  const actions=el("div","mw-recent-actions");
  const replay=el("button","mw-recent-replay",c.replay);replay.type="button";replay.title=c.replayTitle;
  const reset=el("button","mw-recent-reset",c.reset);reset.type="button";
  actions.append(replay,reset);resultsBar.append(count,actions);
  const list=el("div","mw-recent-list");
  shell.append(heading,metrics,creditNote,periods,filterRow,resultsBar,list);
  const p:Panel={shell,locale,count,list,listSignature:null,stats:[tracks,artists,files],replay,reset,
    search:input,local,periods:choices,history:[],renderRows:()=>"",
    availableLocal:()=>[],replayLocal:()=>{},replayTracks:[]};
  const update=()=>paint(p);
  for(const [range,button] of choices)button.addEventListener("click",()=>{filter.range=range;update()});
  input.addEventListener("input",()=>{filter.query=input.value;update()});
  local.addEventListener("change",()=>{filter.localOnly=local.checked;update()});
  reset.addEventListener("click",()=>{
    filter.range="all";filter.query="";filter.localOnly=false;
    input.value="";local.checked=false;update();input.focus();
  });
  replay.addEventListener("click",()=>{
    // Re-check the current library immediately before using the existing
    // transport. Removed files must not be reintroduced by restored metadata.
    paint(p);
    if(p.replayTracks.length)p.replayLocal(p.replayTracks,c.context);
  });
  return p;
}
window.MWRecentOverview={
  release(){
    // Don't retain detached rows or snapshots when another Media tab replaces
    // this surface. Keep only the ephemeral filter controls' values.
    if(panel){panel.history=[];panel.replayTracks=[];panel=undefined;}
  },
  render(root,history,locale,renderRows,availableLocal,replayLocal){
    const language=locale.startsWith("en")?"en":"ru";
    if(!panel||panel.locale!==language||panel.shell.parentElement!==root){
      panel=makePanel(language);root.replaceChildren(panel.shell);
    }
    // Preserve focus and the user's draft search while a new track updates
    // history in app.js. Language switching rebuilds the captions, not the draft.
    panel.history=history;panel.renderRows=renderRows;panel.availableLocal=availableLocal;
    panel.replayLocal=replayLocal;paint(panel);
  }
};
