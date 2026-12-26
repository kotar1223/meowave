/* Packaged recovery for a missing *core* module. Never loads remote code,
   retries playback, or creates another session/router. The normal React
   entry-chunk failure is already handled by basicFocusShell in main.ts. */
(function(){
 var root=document.documentElement;
 function button(label,action){var b=document.createElement("button");b.type="button";b.className="btn";b.textContent=label;b.onclick=action;return b}
 function check(){
  if(window.MWDISC&&window.MW3&&window.MWPulseLook){root.setAttribute("data-focus-core","ready");return}
  if(root.getAttribute("data-focus-core")==="missing")return;
  root.setAttribute("data-focus-core","missing");
  var ru=(root.lang||"ru").indexOf("ru")===0,word=function(r,e){return ru?r:e};
  var legacy=window.MW_LEGACY_READY&&window.MW_CLASSIC_READY&&window.S&&typeof window.go==="function";
  var alert=document.createElement("section");alert.id="focus-compat-alert";alert.setAttribute("role","alert");
  var msg=document.createElement("p");msg.textContent=word("Новый интерфейс не загрузился. Перезапустите приложение или обновите Android System WebView.","The new interface could not load. Restart the app or update Android System WebView.");alert.appendChild(msg);
  alert.appendChild(button(word("Перезапустить","Restart"),function(){location.reload()}));
  if(!legacy){root.setAttribute("data-focus-legacy","missing");var frame=document.getElementById("app");if(frame){frame.inert=true;frame.setAttribute("aria-hidden","true")}document.body.appendChild(alert);return}
  alert.appendChild(button(word("Понятно","Dismiss"),function(){alert.hidden=true}));
  // Existing playback/import actions only. Do not retry unavailable Wave or
  // display invented provider radio, chat or room content.
  var main=document.getElementById("v-home"),flow=main&&main.querySelector(".pulse-home-scroll");
  if(flow)flow.insertBefore(alert,flow.firstChild);else document.body.appendChild(alert);
  var tune=document.getElementById("wv-tune"),start=document.getElementById("start"),copy=document.getElementById("hero-s"),collections=document.getElementById("focus-collections");
  if(tune&&!window.MWDISC)tune.disabled=true;
  if(start&&!window.MWDISC){start.textContent=word("Добавить музыку","Add music");start.onclick=function(){var b=document.getElementById("pulse-add-files");if(b)b.click()}}
  if(copy&&!window.MWDISC)copy.textContent=word("Доступны базовые функции медиатеки. Волна и новые разделы не загрузились.","Basic library functions are available. Wave and new sections did not load.");
  if(collections&&!window.MWDISC)collections.hidden=true;
  var look=document.getElementById("settings-wave-look");if(look&&!window.MWPulseLook)look.disabled=true;
  // More is otherwise empty because the modern route was never mounted.
  var more=document.getElementById("v-more");
  if(more&&root.getAttribute("data-focus-ready")!=="true"&&root.getAttribute("data-focus-fallback")!=="true"){
   var sec=document.createElement("section"),h=document.createElement("h2");sec.className="focus-more-page";h.textContent=word("Базовый интерфейс","Basic interface");sec.appendChild(h);
   sec.appendChild(button(word("Медиа","Media"),function(){window.go("library")}));
   sec.appendChild(button(word("Настройки","Settings"),function(){window.go("settings")}));
   more.appendChild(sec);
  }
 }
 // An ordinary complete packaged load initializes MWDISC before load. Give
 // a slow device time; only fall back when the real core never initialized.
 function later(){setTimeout(check,1200)}
 if(document.readyState==="complete")later();else addEventListener("load",later,{once:true});
 // A missing optional external asset must not postpone recovery forever.
 setTimeout(function(){if(!window.MWDISC||!window.MW3||!window.MWPulseLook)check()},7000);
})();
