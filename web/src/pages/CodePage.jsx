import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft, BookOpen, Check, Copy, Download, ExternalLink, Eye, EyeOff, FilePlus,
  Maximize2, RefreshCw, Sparkles, Square, Trash2, X,
} from "lucide-react";
import Markdown from "../components/Markdown.jsx";
import CodePreview from "../components/CodePreview.jsx";
import Runner, { runnable } from "../components/Runner.jsx";
import CodeEditor from "../components/CodeEditor.jsx";
import { FullPreview, openInNewTab } from "../components/PreviewTools.jsx";
import { apiFetch, apiRequest, CHAT_API, IS_NATIVE } from "../auth/api.js";
import { useBackHandler } from "../lib/backStack.js";
import { createId, downloadText } from "../lib/history.js";
import { readDelta, readEvents } from "../lib/stream.js";
import { splitThink } from "../lib/think.js";

const MAX_CODE = 15000;
const TASKS = {
  generate: "Write code for this request:",
  explain: "Explain this code step by step:",
};

// Only a web page can be shown in the preview frame; Java, C++, Python and the like cannot.
const HTML_TAG = /<(!doctype html|html|head|body|div|span|p|h[1-6]|a|ul|ol|li|button|form|input|section|main|header|footer|nav|table|img|canvas|svg|style|script)\b/i;
const isHtml = (code) => HTML_TAG.test(code);

const LANGUAGE_NAMES = { cpp: "C++", csharp: "C#", xml: "HTML", javascript: "JavaScript", typescript: "TypeScript", php: "PHP", sql: "SQL", css: "CSS", json: "JSON" };
const languageLabel = (lang) => (lang ? LANGUAGE_NAMES[lang] || lang.charAt(0).toUpperCase() + lang.slice(1) : "");

const FILE_NAMES = {
  html: "index.html", java: "Main.java", cpp: "main.cpp", c: "main.c", python: "main.py", javascript: "script.js",
  typescript: "main.ts", css: "styles.css", csharp: "Program.cs", go: "main.go", rust: "main.rs", php: "index.php",
  sql: "query.sql", bash: "script.sh", json: "data.json", xml: "data.xml",
};
const defaultName = (lang) => FILE_NAMES[lang] || "untitled.txt";

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };
  return [copied, copy];
}

export default function CodePage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(state?.code?.slice(0, MAX_CODE) || "");
  const [name, setName] = useState("");
  const [detected, setDetected] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState("");
  const [preview, setPreview] = useState(() => (state?.code && isHtml(state.code) ? { run: 1 } : null));
  const [fromChat, setFromChat] = useState(Boolean(state?.code));
  const [full, setFull] = useState(false);
  const [codeCopied, copyCode] = useCopy();
  const [resultCopied, copyResult] = useCopy();
  const abort = useRef(null);

  // The preview follows the editor a moment after the user stops typing.
  const [previewCode, setPreviewCode] = useState(code);
  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewCode(code), 500);
    return () => window.clearTimeout(timer);
  }, [code]);

  const web = isHtml(code);
  const languageKey = web ? "html" : detected;
  const language = web ? "HTML" : languageLabel(detected);
  const lines = code ? code.split("\n").length : 0;

  // ---------- temporary files ----------
  // Nothing is stored: the code lives only on this screen until the user downloads it.
  const downloaded = useRef(code); // code opened from chat is still in the chat, so it is not at risk
  const unsaved = Boolean(code.trim()) && code !== downloaded.current;
  const canDiscard = () => !unsaved || window.confirm("This code is temporary and has not been downloaded. Discard it?");

  useEffect(() => {
    if (state?.code) navigate("/code", { replace: true, state: null });
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!unsaved) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const startBlank = () => {
    abort.current?.abort();
    downloaded.current = "";
    setFromChat(false);
    setCode("");
    setName("");
    setResult("");
    setPreview(null);
  };

  const newFile = () => { if (canDiscard()) startBlank(); };

  const downloadFile = async () => {
    const fileName = name.trim().replace(/[\\/:*?"<>|]+/g, "-") || defaultName(languageKey);
    await downloadText(fileName, code, "text/plain");
    downloaded.current = code;
    setName(fileName);
  };

  // ---------- AI ----------
  const run = async (kind) => {
    let selection;
    try { selection = JSON.parse(localStorage.getItem("nemotron-workbench-model")); } catch { /* none */ }
    if (!selection?.modelId) { setResult("Choose a model on the chat screen first."); return; }
    abort.current = new AbortController();
    setBusy(true);
    setTask(kind);
    setResult("");
    let answer = "";
    let finish = "";
    try {
      const response = await apiFetch(CHAT_API, {
        method: "POST",
        signal: abort.current.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: selection.provider, model: selection.modelId, temporary: true,
          conversationId: createId(), userMessageId: createId(), assistantMessageId: createId(),
          messages: [{ role: "user", content: `${TASKS[kind]}\n\n${code}` }],
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Request failed.");
      }
      for await (const event of readEvents(response)) {
        const delta = readDelta(event);
        answer += delta.content;
        finish = delta.finish || finish;
        setResult(splitThink(answer).answer);
      }
      if (!splitThink(answer).answer.trim()) setResult("The model returned no answer. Try again.");
      else if (finish === "length") setResult((text) => `${text}\n\n**Cut off:** the answer hit the length limit. Try a smaller piece of code.`);
    } catch (error) {
      if (error.name !== "AbortError") setResult(`${splitThink(answer).answer}\n\n**Error:** ${error.message}`);
    } finally { setBusy(false); }
  };

  // Open the code from the answer as a new temporary file.
  const useResult = () => {
    const blocks = [...result.matchAll(/```(\w*)[^\n]*\n([\s\S]*?)```/g)];
    if (!blocks.length) return;
    const pageBlocks = blocks.filter((b) => /^(html|css|js|javascript)$/i.test(b[1]));
    const text = (pageBlocks.length ? pageBlocks.map(([, lang, body]) => (
      /css/i.test(lang) ? `<style>\n${body}</style>` : /^j/i.test(lang) ? `<script>\n${body}</script>` : body
    )).join("\n") : blocks[0][2]).slice(0, MAX_CODE);
    if (!canDiscard()) return;
    setName("");
    setFromChat(false);
    setCode(text);
    setPreview(isHtml(text) ? { run: Date.now() } : null);
  };

  const onLanguage = useCallback((lang) => setDetected(lang), []);
  const showPreview = web && preview;
  const hasOutput = Boolean(result) || busy || Boolean(showPreview);
  const newTab = () => { if (!openInNewTab(code)) setFull(true); };

  return (
    <main className="ws-page">
      <div className="ws-shell">
        <header className="ws-top">
          <Link to="/chat" className="ws-back" onClick={(e) => { if (!canDiscard()) e.preventDefault(); }}><ArrowLeft size={16} />Back to chat</Link>
          <div className="ws-title">
            <h1>Coding workspace</h1>
            <p>Write or paste code, then generate, explain{web ? " or preview it" : ""}. Files are temporary: download to keep your code.</p>
          </div>
        </header>

        <div className={`ws-grid${hasOutput ? " split" : ""}`}>
          <section className="ws-card" aria-label="Editor">
            <div className="ws-head">
              <span className="ws-dots" aria-hidden="true"><i /><i /><i /></span>
              <input className="ws-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
                placeholder={defaultName(languageKey)} aria-label="File name" spellCheck={false} />
              <button type="button" className="ws-iconbtn" onClick={newFile} aria-label="New temporary file" title="New temporary file"><FilePlus size={16} /></button>
              <button type="button" className="ws-iconbtn" onClick={downloadFile} disabled={!code} aria-label="Download file" title="Download file">
                <Download size={15} />
              </button>
              <button type="button" className="ws-iconbtn" onClick={() => copyCode(code)} disabled={!code} aria-label="Copy code" title="Copy code">
                {codeCopied ? <Check size={15} /> : <Copy size={15} />}
              </button>
              <button type="button" className="ws-iconbtn" onClick={newFile} disabled={!code} aria-label="Clear editor" title="Clear editor">
                <Trash2 size={15} />
              </button>
            </div>
            <div className="ws-sub">
              {language && <span className="ws-chip">{language}</span>}
              <span className="ws-meta">{lines} {lines === 1 ? "line" : "lines"} · {code.length.toLocaleString()}/{MAX_CODE.toLocaleString()}</span>
              <span className="ws-spacer" />
              <span className="ws-status">Temporary · not saved</span>
            </div>
            {fromChat && (
              <div className="ws-note" role="note">
                <span>You are editing a copy. The code in your chat stays exactly as it was.</span>
                <button type="button" className="ws-iconbtn" onClick={() => setFromChat(false)} aria-label="Dismiss"><X size={14} /></button>
              </div>
            )}
            <CodeEditor value={code} onChange={setCode} onLanguage={onLanguage}
              placeholder="Paste code here, or describe what you want to build…" />
            <div className="ws-actions">
              <button type="button" className="code-action primary" disabled={busy || !code.trim()} onClick={() => run("generate")}>
                <Sparkles size={15} />{busy && task === "generate" ? "Generating…" : "Generate code"}
              </button>
              <button type="button" className="code-action" disabled={busy || !code.trim()} onClick={() => run("explain")}>
                <BookOpen size={15} />{busy && task === "explain" ? "Explaining…" : "Explain"}
              </button>
              {web && (
                <button type="button" className={`code-action${showPreview ? " active" : ""}`} onClick={() => setPreview(showPreview ? null : { run: Date.now() })} aria-pressed={Boolean(showPreview)}>
                  {showPreview ? <EyeOff size={15} /> : <Eye size={15} />}{showPreview ? "Close preview" : "Preview"}
                </button>
              )}
              {runnable(languageKey) && <Runner key={languageKey} code={code} kind={runnable(languageKey)} />}
              {busy && <button type="button" className="code-action danger" onClick={() => abort.current?.abort()}><Square size={14} />Stop</button>}
            </div>
          </section>

          {hasOutput && (
            <div className="ws-side">
              {showPreview && (
                <section className="ws-card" aria-label="Live preview">
                  <div className="ws-head">
                    <Eye size={15} /><span>Live preview</span>
                    <span className="ws-spacer" />
                    <button type="button" className="ws-iconbtn" onClick={() => setPreview({ run: Date.now() })} aria-label="Reload preview" title="Reload"><RefreshCw size={15} /></button>
                    <button type="button" className="ws-iconbtn" onClick={() => setFull(true)} aria-label="Full screen" title="Full screen"><Maximize2 size={15} /></button>
                    {!IS_NATIVE && <button type="button" className="ws-iconbtn" onClick={newTab} aria-label="Open in new tab" title="Open in new tab"><ExternalLink size={15} /></button>}
                    <button type="button" className="ws-iconbtn" onClick={() => setPreview(null)} aria-label="Close preview" title="Close"><X size={16} /></button>
                  </div>
                  <CodePreview key={preview.run} code={previewCode} toolbar={false} />
                </section>
              )}
              {(result || busy) && (
                <section className="ws-card" aria-label="AI response">
                  <div className="ws-head">
                    <Sparkles size={15} /><span>{task === "explain" ? "Explanation" : "Generated code"}</span>
                    <span className="ws-spacer" />
                    <button type="button" className="ws-iconbtn" onClick={() => copyResult(result)} disabled={!result} aria-label="Copy response" title="Copy response">
                      {resultCopied ? <Check size={15} /> : <Copy size={15} />}
                    </button>
                  </div>
                  <div className="ws-body">
                    {result ? <Markdown content={result} /> : <div className="typing" aria-label="Thinking"><i /><i /><i /></div>}
                  </div>
                  {!busy && result.includes("```") && (
                    <div className="ws-actions">
                      <button type="button" className="code-action" onClick={useResult}>Open as new file</button>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      </div>
      {full && web && <FullPreview code={code} onClose={() => setFull(false)} onNewTab={newTab} />}
    </main>
  );
}
