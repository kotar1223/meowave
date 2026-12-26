/** Progressive rendering for mixed track, history and playlist rows in the
 * WebView. The source and format callback remain authoritative; selection and
 * the audio engine have no dependency on row/window positions. */
export const INITIAL_ROWS=60, BATCH_ROWS=120, MAX_SAVED_CONTEXTS=96;
interface Pending {key:number;context:string;end:number;length:number;render:(at:number)=>string}
export interface RowPageBridge {
  render<T>(items:readonly T[],context:string,paint:(item:T,index:number)=>string,attrs?:string):string;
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
    let html="";for(let i=p.end;i<end;i++)html+=p.render(i);
    el.insertAdjacentHTML("beforebegin",html);
    p.end=end;remember(p.context,end);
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
      if(observer)observer.observe(el);
      else {
        // Old WebViews without IO can still use the keyboard/touch to read
        // all rows, without rendering a thousand tracks synchronously.
        el.removeAttribute("aria-hidden");el.removeAttribute("class");
        el.className="rows-more rows-more-manual";
        const b=doc.createElement("button");b.type="button";b.className="btn sm";
        b.textContent=doc.documentElement.lang.startsWith("en")?"Show more":"Показать ещё";
        b.addEventListener("click",()=>drain(el));el.append(b);
      }
    }
  };
  const bridge:RowPageBridge={render<T>(items:readonly T[],context:string,paint:(item:T,index:number)=>string,attrs=""){
    const end=Math.min(items.length,Math.max(INITIAL_ROWS,seen.get(context)??0));
    const at=(i:number)=>{const item=items[i];return item===undefined?"":paint(item,i);};
    let out='<div class="rows" data-listctx="'+attr(context)+'"'+attrs+'>';
    for(let i=0;i<end;i++)out+=at(i);
    if(end<items.length){
      const key=++seq;pending.set(key,{key,context,end,length:items.length,render:at});
      out+='<div class="rows-more" data-more="'+key+'" aria-hidden="true"></div>';
      if(!armed){armed=true;queueMicrotask(arm);}
    } else if(pending.size&&!armed){armed=true;queueMicrotask(arm);}
    remember(context,end);return out+'</div>';
  }};
  window.MWRowPages=bridge;
  return ()=>{observer?.disconnect();pending.clear();seen.clear();if(window.MWRowPages===bridge)delete window.MWRowPages;};
}
