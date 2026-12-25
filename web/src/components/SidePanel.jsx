// A side editor for long answers and code. Open it from anywhere with openPanel().
import React, { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, Code2, Copy, Download, Eye, FileText, Maximize2, Minimize2, SquarePen, X } from "lucide-react";
import CodeEditor from "./CodeEditor.jsx";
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
  const [wide, setWide] = useState(false);
  const [copied, setCopied] = useState(false);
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
  const title = doc.name || (prose ? "Document" : `${language} code`);
  const lines = content.split("\n").length;
  const change = (value) => { edits.set(doc.original, value); setDoc({ ...doc, content: value }); };
  const copy = () => navigator.clipboard?.writeText(content).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => {});
  const tab = (on, value, Icon, label) => (
    <button type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setView(value)}><Icon size={14} />{label}</button>
  );
  const action = (label, Icon, onClick, extra = "") => (
    <button type="button" className={`ws-iconbtn ${extra}`} onClick={onClick} aria-label={label} title={label}><Icon size={16} /></button>
  );
  return (
    <aside className={`side-panel${wide ? " wide" : ""}`} aria-label="Side panel">
      <header>
        <span className="sp-icon">{prose ? <FileText size={18} /> : <Code2 size={18} />}</span>
        <div className="sp-title">
          <b title={title}>{title}</b>
          <small>{prose ? "Document" : language.toUpperCase()}, {lines} {lines === 1 ? "line" : "lines"}</small>
        </div>
        {action(wide ? "Smaller panel" : "Full screen", wide ? Minimize2 : Maximize2, () => setWide(!wide), "sp-wide")}
        {action("Close", X, () => setDoc(null))}
      </header>
      <div className="sp-bar">
        {(prose || html) && (
          <div className="sp-tabs">
            {tab(view, true, Eye, "Preview")}
            {tab(!view, false, Code2, prose ? "Edit" : "Code")}
          </div>
        )}
        <span className="sp-space" />
        {!prose && action("Edit in workspace", SquarePen, () => navigate("/code", { state: { code: content } }))}
        {action(copied ? "Copied" : "Copy", copied ? Check : Copy, copy)}
        {action("Download", Download, () => downloadText(doc.name || `${prose ? "document" : "code"}.${EXT[language] || "txt"}`, content, "text/plain"))}
      </div>
      {view && html ? <CodePreview code={content} toolbar={false} />
        : view ? <div className="side-body"><Suspense fallback={null}><Markdown content={content} /></Suspense></div>
          : prose ? <textarea className="sp-text" value={content} aria-label="Content" onChange={(e) => change(e.target.value)} />
            : <CodeEditor value={content} onChange={change} maxLength={200000} />}
      {runnable(language) && <footer><Runner key={`${doc.key}:${content}`} code={content} kind={runnable(language)} /></footer>}
    </aside>
  );
}
