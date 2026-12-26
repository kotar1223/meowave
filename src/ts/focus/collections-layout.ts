/** Device-local layout preference only. Actual collection records and their
 * real library routes remain owned by discover.ts. No new data source. */
export type CollectionLayout="compact"|"grid";
export const COLLECTION_LAYOUT_KEY="mw.focus.collections.layout.v1";
export const isCollectionLayout=(v:unknown):v is CollectionLayout=>v==="compact"||v==="grid";
export function preferredCollectionLayout(saved:unknown,mobile:boolean):CollectionLayout {
 return isCollectionLayout(saved)?saved:mobile?"compact":"grid";
}
export function mountCollectionLayout(section:HTMLElement,button:HTMLButtonElement,language:()=>string):()=>void {
 let saved:string|null=null;try{saved=localStorage.getItem(COLLECTION_LAYOUT_KEY)}catch{}
 let layout=preferredCollectionLayout(saved,document.documentElement.hasAttribute("data-mobile"));
 const paint=()=>{
  const ru=language()==="ru",grid=layout==="grid";
  section.dataset.layout=layout;button.setAttribute("aria-pressed",String(grid));
  button.setAttribute("aria-label",ru?"Крупные плитки":"Large cover grid");
  button.title=grid?(ru?"Переключить на компактный вид":"Switch to compact layout"):(ru?"Показать крупные плитки":"Show large covers");
  const text=button.querySelector<HTMLElement>(".focus-collections-layout-label");if(text)text.textContent=ru?"Плитки":"Covers";
 };
 const toggle=()=>{layout=layout==="grid"?"compact":"grid";try{localStorage.setItem(COLLECTION_LAYOUT_KEY,layout)}catch{}paint()};
 button.addEventListener("click",toggle);const lang=new MutationObserver(paint);lang.observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});paint();
 return ()=>{button.removeEventListener("click",toggle);lang.disconnect()}
}
