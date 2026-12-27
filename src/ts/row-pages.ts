/** Progressive rendering for mixed track, history and playlist rows in the
 * WebView. The source and format callback remain authoritative; selection and
 * the audio engine have no dependency on row/window positions. */
export const INITIAL_ROWS=60, BATCH_ROWS=120, MAX_SAVED_CONTEXTS=96;
interface Pending {key:number;pageKey:string;end:number;length:number;render:(at:number)=>string}
export interface RowPageBridge {
  render<T>(items:readonly T[],context:string,paint:(item:T,index:number)=>string,attrs?:string,pageKey?:string):string;
}
declare global { interface Window { MWRowPages?:RowPageBridge } }
function attr(s:string):string {
  return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
}
export function attachRowPages(doc:Document=document):()=>void {
  const pending=new Map<number,Pending>(),seen=new Map<string,number>();
  let seq=0,armed=false,observer:IntersectionObserver|undefined;
  const remember=(context:string,n:number)=>{
    seen.delete(context);seen.set(context,n);
    if(seen.size>MAX_SAVED_CONTEXTS){const oldest=seen.keys().next();if(!oldest.done)seen.delete(oldest.value);}
  };
  const drain=(el:HTMLElement)=>{
    const key=Number(el.dataset.more),p=pending.get(key);
    if(!p||!el.isConnected){observer?.unobserve(el);pending.delete(key);return;}
    const end=Math.min(p.length,p.end+BATCH_ROWS);
    const keyboardOwned=el.contains(doc.activeElement),before=el.previousElementSibling;
    let html="";for(let i=p.end;i<end;i++)html+=p.render(i);
    el.insertAdjacentHTML("beforebegin",html);
    // Focus the first newly arrived audio action, not the sentinel (which may
    // be many screens below now, or removed). Automatic scroll-only paging
    // must never move keyboard focus or the viewport.
    if(keyboardOwned&&before){
      const first=before.nextElementSibling?.querySelector<HTMLElement>("[data-row-play],button:not(:disabled),[tabindex='0']");
      first?.focus({preventScroll:true});
      first?.scrollIntoView({block:"nearest"});
    }
    p.end=end;remember(p.pageKey,end);
    if(end===p.length){observer?.unobserve(el);el.remove();pending.delete(key);return;}
    if(observer){observer.unobserve(el);observer.observe(el);}
  };
  const arm=()=>{
    armed=false;
    const nodes=Array.from(doc.querySelectorAll<HTMLElement>(".rows-more[data-more]"));
    const present=new Set(nodes.map(el=>Number(el.dataset.more)));
    for(const key of pending.keys())if(!present.has(key))pending.delete(key);
    if(!observer && typeof IntersectionObserver==="function"){
      observer=new IntersectionObserver(events=>events.forEach(e=>{
        if(e.isIntersecting && e.target instanceof HTMLElement)drain(e.target);
      }),{rootMargin:"1200px 0px"});
    }
    for(const el of nodes){
      if(el.dataset.armed||!pending.has(Number(el.dataset.more)))continue;
      el.dataset.armed="1";
      // Every user can reach the next batch from the keyboard, even if an
      // intersection callback hasn't fired yet. Keep automatic paging for
      // ordinary scrolling; this bounded affordance is also the IO fallback.
      el.removeAttribute("aria-hidden");
      el.className="rows-more rows-more-manual";
      const b=doc.createElement("button");b.type="button";b.className="btn sm";
      b.textContent=doc.documentElement.lang.startsWith("en")?"Show more":"Показать ещё";
      b.addEventListener("click",()=>drain(el));el.append(b);
      if(observer)observer.observe(el);
    }
  };
  const bridge:RowPageBridge={render<T>(items:readonly T[],context:string,paint:(item:T,index:number)=>string,attrs="",pageKey=context){
    // Search shares one playback context, but each query has its own reached
    // page count. A broad previous query cannot force a new one to render thousands.
    const end=Math.min(items.length,Math.max(INITIAL_ROWS,seen.get(pageKey)??0));
    const at=(i:number)=>{const item=items[i];return item===undefined?"":paint(item,i);};
    let out='<div class="rows" data-listctx="'+attr(context)+'"'+attrs+'>';
    for(let i=0;i<end;i++)out+=at(i);
    if(end<items.length){
      const key=++seq;pending.set(key,{key,pageKey,end,length:items.length,render:at});
      out+='<div class="rows-more" data-more="'+key+'" aria-hidden="true"></div>';
      if(!armed){armed=true;queueMicrotask(arm);}
    } else if(pending.size&&!armed){armed=true;queueMicrotask(arm);}
    remember(pageKey,end);return out+'</div>';
  }};
  window.MWRowPages=bridge;
  return ()=>{observer?.disconnect();pending.clear();seen.clear();if(window.MWRowPages===bridge)delete window.MWRowPages;};
}
