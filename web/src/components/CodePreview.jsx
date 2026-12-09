import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, Maximize2 } from "lucide-react";
import { IS_NATIVE } from "../auth/api.js";
import { FullPreview, openInNewTab } from "./PreviewTools.jsx";

// Posts console output and errors to the app. Kept on one line so error line numbers still match.
const HOOK = `<script>(()=>{const s=(t,a)=>parent.postMessage({log:t+": "+a.map(String).join(" ")},"*");for(const k of["log","warn","error"]){const o=console[k];console[k]=(...a)=>{s(k,a);o(...a)}}addEventListener("error",e=>s("error",[e.message,"(line "+e.lineno+")"]));addEventListener("unhandledrejection",e=>s("error",[e.reason]))})()</script>`;

// `toolbar` adds the Full screen and New tab buttons above the page; the workspace has its own, so it turns this off.
export default function CodePreview({ code, toolbar = true }) {
  const frame = useRef(null);
  const [logs, setLogs] = useState([]);
  const [full, setFull] = useState(false);
  const newTab = () => { if (!openInNewTab(code)) setFull(true); };
  useEffect(() => {
    const onMessage = (event) => {
      // Accept messages from our own preview frame only.
      if (event.source !== frame.current?.contentWindow || typeof event.data?.log !== "string") return;
      setLogs((list) => [...list.slice(-99), event.data.log.slice(0, 500)]);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const doctype = code.match(/^\s*<!doctype[^>]*>/i)?.[0] || "";
  return (
    <div className="preview">
      {toolbar && (
        <div className="preview-bar">
          <span>Preview</span>
          <button type="button" className="preview-btn" onClick={() => setFull(true)}><Maximize2 size={14} />Full screen</button>
          {!IS_NATIVE && <button type="button" className="preview-btn" onClick={newTab}><ExternalLink size={14} />Open in new tab</button>}
        </div>
      )}
      <iframe ref={frame} title="Preview" sandbox="allow-scripts allow-modals" srcDoc={doctype + HOOK + code.slice(doctype.length)} />
      <pre className="console" aria-label="Preview console">{logs.join("\n") || "Console: no messages"}</pre>
      {full && <FullPreview code={code} onClose={() => setFull(false)} onNewTab={newTab} />}
    </div>
  );
}
