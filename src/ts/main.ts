import { basicFocusShell } from "./focus-fallback";
import { attachRowPages } from "./row-pages";
/* The TypeScript side of the page — Vite builds this into dist/bundle/.

   Step 2 of the stack rewrite (HANDOFF.md): screens move here from the
   classic scripts one at a time. A module that only defines things runs
   right away; one that needs app.js's globals starts in afterLegacy(),
   right after the last classic script (src/ready.js). Order of the starts
   is the order the old scripts had on the page. */
import "./editor/install";
import { mountLocalArt } from "./local-art-host";
import "./naudio";
import "./e2e";
import "./recent-overview";
import "./fx";
import { afterLegacy } from "./legacy";
import { initM3 } from "./m3";
import { initDiscover } from "./discover";
import { initSearch } from "./search";
import { initMessenger } from "./messenger";
import { initChat } from "./chat";
import { initProfile } from "./profile";
import { initCustom } from "./custom";
import { initUpdate } from "./update";
import { initCovers } from "./covers";
import { initAura } from "./aura";
import { initPulse } from "./pulse";
import { mountFocusMotion } from "./focus/motion";

/* m3 first: window.mwDialog is there for every module after it; then
   discover, as the old scripts stood (search draws its shelves with it);
   the messenger after search and before chat, where messenger.js stood
   (its applyI18n() at start goes through m3's and discover's wrappers). */
attachRowPages();
afterLegacy(mountLocalArt);
afterLegacy(initM3);
afterLegacy(initDiscover);
afterLegacy(initSearch);
afterLegacy(initMessenger);
afterLegacy(initChat);
afterLegacy(initProfile);
afterLegacy(initCustom);
afterLegacy(initUpdate);
afterLegacy(initCovers);
afterLegacy(initAura);

afterLegacy(initPulse);
afterLegacy(() => {const stop=mountFocusMotion();window.addEventListener("pagehide",e=>{if(!e.persisted)stop()});});

// Native transport stays authoritative; lazy-load the local Focus renderer.
afterLegacy(() => { void import("./focus/entry").then(({mountFocusShell})=>mountFocusShell()).catch(e=>{ console.warn("[Focus] Using the basic shell:", e); basicFocusShell(); }); });
