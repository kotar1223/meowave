/** Only when the packaged Focus entry chunk did not load at startup. The
 * primary controls still belong to app.js; don't mount a second router. */
export function basicFocusShell():void {
  const page=document.getElementById("v-more"),rail=document.getElementById("rail");
  if(!page||!rail||rail.dataset.focusReact==="true"||document.documentElement.dataset.focusFallback)return;
  document.documentElement.dataset.focusFallback="true";
  const sec=document.createElement("section");sec.className="focus-more-page";
  const h=document.createElement("h1");h.dataset.i18n="nav.more";h.textContent=t("nav.more");sec.append(h);
  for(const old of rail.querySelectorAll<HTMLButtonElement>(".rail-group-extra button[data-nav]")){
    const b=document.createElement("button"),label=old.querySelector<HTMLElement>("[data-i18n]");
    const key=label?.dataset.i18n,route=old.dataset.nav;
    if(!key||!route)continue;
    b.type="button";b.className="focus-more-row";b.dataset.focusBasicRoute=route;
    b.dataset.i18n=key;b.textContent=t(key);b.addEventListener("click",()=>go(route));
    sec.append(b);
  }
  page.replaceChildren(sec);
  // These are packaged versions of the existing baseline adapters, not remote
  // scripts. Only use them before React claims the shared controls.
  const source=(file:string)=>{const s=document.createElement("script");s.src="./"+file;
    s.addEventListener("error",()=>console.warn("[Focus] Offline adapter unavailable:",file),{once:true});
    document.head.append(s);};
  source("choice.js");
  if(document.documentElement.hasAttribute("data-mobile"))source("mobile/mobile.js");
}
