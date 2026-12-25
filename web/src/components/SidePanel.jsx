// A side editor for long answers and code. Open it from anywhere with openPanel().
import React, { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Copy, Download, Eye, Pencil, X } from "lucide-react";
import CodePreview from "./CodePreview.jsx";
import Runner, { runnable } from "./Runner.jsx";
import { useBackHandler } from "../lib/backStack.js";
import { downloadText } from "../lib/history.js";

const Markdown = lazy(() => import("./Markdown.jsx"));
const EXT = { javascript: "js", js: "js", python: "py", py: "py", html: "html", css: "css", java: "java", cpp: "cpp", c: "c", json: "json", sql: "sql", typescript: "ts", markdown: "md" };
// Edits are remembered (until the page is reloaded), keyed by the original text.
export const edits = new Map();
export const openPanel = (original, language = "markdown", name = "") =>
  window.dispatchEvent(new CustomEvent("open-panel", { detail: { original, content: edits.get(original) ?? original, language, name, key: Date.now() } }));

export default function SidePanel() {
  const [doc, setDoc] = useState(null);
  const [view, setView] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useBackHandler(Boolean(doc), () => setDoc(null));
  useEffect(() => {
    const open = (e) => { setDoc(e.detail); setView(e.detail.language === "markdown"); };
    window.addEventListener("open-panel", open);
    return () => window.removeEventListener("open-panel", open);
  }, []);
  useEffect(() => setDoc(null), [pathname]);
  if (!doc) return null;
  const { content, language } = doc;
  const prose = language === "markdown";
  const html = /^html?$/.test(language);
  return (
    <aside className="side-panel" aria-label="Side panel">
      <header>
        <b>{doc.name || (prose ? "Document" : language)}</b>
        {(prose || html) && <button type="button" className="code-action" onClick={() => setView(!view)}>{view ? <Pencil size={14} /> : <Eye size={14} />}{view ? "Edit" : "Preview"}</button>}
        {runnable(language) && <Runner key={`${doc.key}:${content}`} code={content} kind={runnable(language)} />}
        {!prose && <button type="button" className="code-action" onClick={() => navigate("/code", { state: { code: content } })}>Edit in workspace</button>}
        <button type="button" className="ws-iconbtn" onClick={() => navigator.clipboard?.writeText(content).catch(() => {})} aria-label="Copy" title="Copy"><Copy size={15} /></button>
        <button type="button" className="ws-iconbtn" onClick={() => downloadText(doc.name || `${prose ? "document" : "code"}.${EXT[language] || "txt"}`, content, "text/plain")} aria-label="Download" title="Download"><Download size={15} /></button>
        <button type="button" className="ws-iconbtn" onClick={() => setDoc(null)} aria-label="Close" title="Close"><X size={16} /></button>
      </header>
      {view && html ? <CodePreview code={content} toolbar={false} />
        : view ? <div className="side-body"><Suspense fallback={null}><Markdown content={content} /></Suspense></div>
          : <textarea value={content} spellCheck={prose} aria-label="Content" onChange={(e) => { edits.set(doc.original, e.target.value); setDoc({ ...doc, content: e.target.value }); }} />}
    </aside>
  );
}
