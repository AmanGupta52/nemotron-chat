import React, { useEffect } from "react";
import { ExternalLink, Eye, X } from "lucide-react";
import { IS_NATIVE } from "../auth/api.js";
import { useBackHandler } from "../lib/backStack.js";

// Opens the page full size in a new browser tab. The code runs inside a sandboxed frame, so it can never
// reach this app's storage or session even though the wrapper page comes from this site.
// Returns false when the browser blocked the new tab.
export function openInNewTab(code) {
  const attribute = code.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview</title><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style></head><body><iframe sandbox="allow-scripts allow-modals allow-forms allow-popups" srcdoc="${attribute}"></iframe></body></html>`;
  const url = URL.createObjectURL(new Blob([page], { type: "text/html" }));
  const tab = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(tab);
}

// The page filling the whole screen inside the app. This is also the way to see it in the Android app,
// where there are no browser tabs.
export function FullPreview({ code, onClose, onNewTab }) {
  useBackHandler(true, onClose);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="ws-full" role="dialog" aria-modal="true" aria-label="Full screen preview">
      <div className="ws-full-bar">
        <Eye size={15} /><span>Preview</span>
        <span className="ws-spacer" />
        {!IS_NATIVE && <button type="button" className="ws-iconbtn" onClick={onNewTab} aria-label="Open in new tab" title="Open in new tab"><ExternalLink size={16} /></button>}
        <button type="button" className="ws-iconbtn" onClick={onClose} aria-label="Close full screen" title="Close"><X size={18} /></button>
      </div>
      <iframe title="Full screen preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={code} />
    </div>
  );
}
