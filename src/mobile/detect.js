/* Mark phone layout before first paint (the viewport meta and boot.js now
   precede this script). Test ?mobile=1 still works in a desktop browser;
   a real Android Tauri shell cannot inherit a stale desktop test override. */
(function(){
 var de=document.documentElement,os=de.getAttribute("data-os")||"";
 function css(prop,value){try{return !!window.CSS&&CSS.supports(prop,value)}catch(_){return false}}
 function selector(){try{return !!window.CSS&&CSS.supports("selector(:has(*))")}catch(_){return false}}
 de.setAttribute("data-css-has",String(selector()));
 de.setAttribute("data-css-dvh",String(css("height","100dvh")));
 de.setAttribute("data-css-color-mix",String(css("color","color-mix(in srgb, white, black)")));
 de.setAttribute("data-css-oklch",String(css("color","oklch(50% 0.1 40)")));
 var force=null;
 try{
  var q=/[?&]mobile=([01])/.exec(location.search);
  if(q)localStorage.setItem("mw.forceMobile",q[1]);
  force=localStorage.getItem("mw.forceMobile");
 }catch(_){}
 var physical=os==="android"||os==="ios",native=de.getAttribute("data-shell")==="tauri";
 // A native desktop must never switch to a phone shell because of the
 // browser preview flag, CSS viewport width or desktop scaling.
 var on=native?physical:(force==="1"||(force!=="0"&&physical));
 if(!on)return;
 de.setAttribute("data-mobile",os==="android"?"android":"ios");
 var last="",maxHeight={},scheduled=0;
 function orient(){
  // The keyboard may make a tall phone's *visible* viewport wider than it
  // is high. That is not rotation. Prefer operating-system screen orientation
  // in a real shell, then physical screen bounds, then the current viewport.
  if(physical){
   try{
    var type=screen.orientation&&screen.orientation.type;
    if(type&&type.indexOf("portrait")===0){de.setAttribute("data-orient-source","screen");return "port"}
    if(type&&type.indexOf("landscape")===0){de.setAttribute("data-orient-source","screen");return "land"}
    if(screen.width>0&&screen.height>0&&screen.width!==screen.height){de.setAttribute("data-orient-source","screen-size");return screen.width>screen.height?"land":"port"}
   }catch(_){}
  }
  de.setAttribute("data-orient-source","viewport");
  return innerWidth>innerHeight?"land":"port";
 }
 function editing(){var e=document.activeElement;return !!e&&(e.tagName==="TEXTAREA"||e.tagName==="INPUT"&&/^(text|search|email|password|url|tel|number)?$/i.test(e.type||"")||e.isContentEditable)}
 function update(){
  scheduled=0;
  var vv=window.visualViewport,h=vv&&vv.height>0?vv.height:innerHeight,w=vv&&vv.width>0?vv.width:innerWidth;
  var candidate=orient(),edit=editing(),baseline=maxHeight[last]||0;
  // On engines without screen dimensions retain previous orientation for a
  // likely IME resize; release it on a genuine non-editable resize/rotation.
  if(edit&&last&&candidate!==last&&baseline-h>100&&de.getAttribute("data-orient-source")==="viewport")candidate=last;
  last=candidate;de.setAttribute("data-orient",candidate);
  var full=maxHeight[candidate]||0;
  if(!edit||!full)maxHeight[candidate]=Math.max(h,innerHeight);
  full=maxHeight[candidate]||h;
  var keyboard=edit&&full-h>Math.max(100,full*.16);
  if(keyboard)de.setAttribute("data-keyboard-open","true");else de.removeAttribute("data-keyboard-open");
  de.style.setProperty("--mw-viewport-height",Math.round(h)+"px");
  de.style.setProperty("--mw-viewport-width",Math.round(w)+"px");
 }
 function queue(){if(!scheduled)scheduled=requestAnimationFrame(update)}
 update();
 addEventListener("resize",queue,{passive:true});
 addEventListener("orientationchange",function(){setTimeout(queue,50)},{passive:true});
 if(screen.orientation&&screen.orientation.addEventListener)screen.orientation.addEventListener("change",queue);
 if(window.visualViewport)window.visualViewport.addEventListener("resize",queue,{passive:true});
 document.addEventListener("focusin",queue,true);document.addEventListener("focusout",queue,true);
})();
