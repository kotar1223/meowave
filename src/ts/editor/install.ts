import { localEditor } from "./local-editor";
declare global { interface Window { MWLocalEditor?:typeof localEditor } }
window.MWLocalEditor=localEditor;

import "./phone-tools.css";
