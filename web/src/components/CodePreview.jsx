import React, { useEffect, useRef, useState } from "react";

// Posts console output and errors to the app. Kept on one line so error line numbers still match.
const HOOK = `<script>(()=>{const s=(t,a)=>parent.postMessage({log:t+": "+a.map(String).join(" ")},"*");for(const k of["log","warn","error"]){const o=console[k];console[k]=(...a)=>{s(k,a);o(...a)}}addEventListener("error",e=>s("error",[e.message,"(line "+e.lineno+")"]));addEventListener("unhandledrejection",e=>s("error",[e.reason]))})()</script>`;

export default function CodePreview({ code }) {
  const frame = useRef(null);
  const [logs, setLogs] = useState([]);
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
      <iframe ref={frame} title="Preview" sandbox="allow-scripts allow-modals" srcDoc={doctype + HOOK + code.slice(doctype.length)} />
      <pre className="console" aria-label="Preview console">{logs.join("\n") || "Console: no messages"}</pre>
    </div>
  );
}
