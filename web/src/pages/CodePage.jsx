import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft, BookOpen, Check, Copy, ExternalLink, Eye, EyeOff, FilePlus, FolderOpen, Loader2,
  Maximize2, RefreshCw, Sparkles, Square, Trash2, X,
} from "lucide-react";
import Markdown from "../components/Markdown.jsx";
import CodePreview from "../components/CodePreview.jsx";
import CodeEditor from "../components/CodeEditor.jsx";
import { apiFetch, apiRequest, CHAT_API, IS_NATIVE, WORKSPACE_API } from "../auth/api.js";
import { useBackHandler } from "../lib/backStack.js";
import { createId } from "../lib/history.js";
import { readDelta, readEvents } from "../lib/stream.js";
import { splitThink } from "../lib/think.js";

const MAX_CODE = 15000;
const SAVE_DELAY_MS = 900;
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

const formatTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};

// Opens the page full size in a new browser tab. The code runs inside a sandboxed frame, so it can never
// reach this app's storage or session even though the wrapper page comes from this site.
function openInNewTab(code) {
  const attribute = code.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview</title><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style></head><body><iframe sandbox="allow-scripts allow-modals allow-forms allow-popups" srcdoc="${attribute}"></iframe></body></html>`;
  const url = URL.createObjectURL(new Blob([page], { type: "text/html" }));
  const tab = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(tab);
}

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

function FullPreview({ code, onClose, onNewTab }) {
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

export default function CodePage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(state?.code?.slice(0, MAX_CODE) || "");
  const [name, setName] = useState("");
  const [detected, setDetected] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState("");
  const [preview, setPreview] = useState(null);
  const [full, setFull] = useState(false);
  const [files, setFiles] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState("idle"); // idle | pending | saving | saved | error
  const [codeCopied, copyCode] = useCopy();
  const [resultCopied, copyResult] = useCopy();
  const abort = useRef(null);
  useBackHandler(filesOpen, () => setFilesOpen(false));

  const web = isHtml(code);
  const languageKey = web ? "html" : detected;
  const language = web ? "HTML" : languageLabel(detected);
  const lines = code ? code.split("\n").length : 0;

  // ---------- saving to the database ----------
  // `saved` is what the server holds; `latest` is what is on screen. Saves run one after another so a
  // new file is never created twice.
  const saved = useRef({ id: null, code: "", name: "" });
  const latest = useRef({});
  latest.current = { id: activeId, code, name, language: languageKey };
  const queue = useRef(Promise.resolve());

  const persist = useCallback(async (keepalive) => {
    const { id, code: text, name: label, language: lang } = latest.current;
    const known = saved.current;
    if (id === known.id && text === known.code && label === known.name) return;
    if (!id && !text.trim()) return;
    setSaveState("saving");
    const fileName = label.trim() || defaultName(lang);
    const body = { name: fileName, content: text, language: lang };
    try {
      const data = id
        ? await apiRequest(`${WORKSPACE_API}?id=${id}`, { method: "PATCH", body, keepalive })
        : await apiRequest(WORKSPACE_API, { method: "POST", body, keepalive });
      const fileId = id || data.file.id;
      const stillBlank = !latest.current.name;
      saved.current = { id: fileId, code: text, name: label ? label : fileName };
      if (!id) { latest.current.id = fileId; setActiveId(fileId); }
      if (!label && stillBlank) { latest.current.name = fileName; setName(fileName); }
      setFiles((list) => [
        { id: fileId, name: fileName, language: lang, size: text.length, updatedAt: data.file.updatedAt },
        ...list.filter((file) => file.id !== fileId),
      ]);
      setSaveState(latest.current.code === text ? "saved" : "pending");
    } catch {
      setSaveState("error");
    }
  }, []);

  const save = useCallback((keepalive = false) => {
    queue.current = queue.current.then(() => persist(keepalive)).catch(() => {});
    return queue.current;
  }, [persist]);

  // Save a moment after the user stops typing.
  useEffect(() => {
    if (!ready) return undefined;
    const known = saved.current;
    if (code === known.code && name === known.name && activeId === known.id) return undefined;
    if (!activeId && !code.trim()) return undefined;
    setSaveState((current) => (current === "saving" ? current : "pending"));
    const timer = window.setTimeout(() => save(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [code, name, activeId, ready, save]);

  // Save straight away when the app is hidden, the page closes or the user leaves the workspace.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === "hidden") save(true); };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
      save(true);
      abort.current?.abort();
    };
  }, [save]);

  const applyFile = (file) => {
    saved.current = { id: file.id, code: file.content, name: file.name };
    latest.current.id = file.id;
    setActiveId(file.id);
    setCode(file.content);
    setName(file.name);
    setResult("");
    setPreview(null);
    setSaveState("saved");
  };

  // Open the most recent file, unless the user came here with code from the chat.
  useEffect(() => {
    let cancelled = false;
    const fromChat = Boolean(state?.code);
    if (fromChat) navigate("/code", { replace: true, state: null });
    (async () => {
      try {
        const data = await apiRequest(WORKSPACE_API);
        if (cancelled) return;
        setFiles(data.files || []);
        if (!fromChat && data.files?.length) {
          const first = await apiRequest(`${WORKSPACE_API}?id=${data.files[0].id}`);
          if (!cancelled) applyFile(first.file);
        }
      } catch {
        if (!cancelled) setSaveState("error");
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startBlank = () => {
    saved.current = { id: null, code: "", name: "" };
    latest.current.id = null;
    setActiveId(null);
    setCode("");
    setName("");
    setResult("");
    setPreview(null);
    setSaveState("idle");
  };

  const newFile = async () => {
    setFilesOpen(false);
    await save();
    startBlank();
  };

  const openFile = async (id) => {
    setFilesOpen(false);
    if (id === activeId) return;
    await save();
    try {
      const data = await apiRequest(`${WORKSPACE_API}?id=${id}`);
      applyFile(data.file);
    } catch {
      setSaveState("error");
    }
  };

  const removeFile = async () => {
    if (!activeId) { abort.current?.abort(); startBlank(); return; }
    if (!window.confirm(`Delete "${name || "this file"}"? This cannot be undone.`)) return;
    try {
      await apiRequest(`${WORKSPACE_API}?id=${activeId}`, { method: "DELETE", body: {} });
    } catch {
      setSaveState("error");
      return;
    }
    const rest = files.filter((file) => file.id !== activeId);
    setFiles(rest);
    startBlank();
    if (rest.length) openFile(rest[0].id);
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

  // Put the code from the answer into the editor. It is saved to the open file like any other edit.
  const useResult = () => {
    const blocks = [...result.matchAll(/```(\w*)[^\n]*\n([\s\S]*?)```/g)];
    if (!blocks.length) return;
    const pageBlocks = blocks.filter((b) => /^(html|css|js|javascript)$/i.test(b[1]));
    setCode((pageBlocks.length ? pageBlocks.map(([, lang, body]) => (
      /css/i.test(lang) ? `<style>\n${body}</style>` : /^j/i.test(lang) ? `<script>\n${body}</script>` : body
    )).join("\n") : blocks[0][2]).slice(0, MAX_CODE));
  };

  const onLanguage = useCallback((lang) => setDetected(lang), []);
  const showPreview = web && preview;
  const hasOutput = Boolean(result) || busy || Boolean(showPreview);
  const newTab = () => { if (!openInNewTab(code)) setFull(true); };

  const status = {
    pending: ["Unsaved changes", null],
    saving: ["Saving…", <Loader2 key="s" size={13} className="spin" />],
    saved: ["Saved", <Check key="c" size={13} />],
    error: ["Couldn't save", null],
  }[saveState];

  return (
    <main className="ws-page">
      <div className="ws-shell">
        <header className="ws-top">
          <Link to="/chat" className="ws-back"><ArrowLeft size={16} />Back to chat</Link>
          <div className="ws-title">
            <h1>Coding workspace</h1>
            <p>Write or paste code, then generate, explain{web ? " or preview it" : ""}. Your files are saved automatically.</p>
          </div>
        </header>

        <div className={`ws-grid${hasOutput ? " split" : ""}`}>
          <section className="ws-card" aria-label="Editor">
            <div className="ws-head">
              <span className="ws-dots" aria-hidden="true"><i /><i /><i /></span>
              <input className="ws-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
                placeholder={defaultName(languageKey)} aria-label="File name" spellCheck={false} />
              <button type="button" className={`ws-iconbtn${filesOpen ? " on" : ""}`} onClick={() => setFilesOpen((on) => !on)} aria-expanded={filesOpen}
                aria-label={`Saved files (${files.length})`} title="Saved files">
                <FolderOpen size={16} />{files.length > 0 && <b className="ws-count">{files.length}</b>}
              </button>
              <button type="button" className="ws-iconbtn" onClick={newFile} aria-label="New file" title="New file"><FilePlus size={16} /></button>
              <button type="button" className="ws-iconbtn" onClick={() => copyCode(code)} disabled={!code} aria-label="Copy code" title="Copy code">
                {codeCopied ? <Check size={15} /> : <Copy size={15} />}
              </button>
              <button type="button" className="ws-iconbtn" onClick={removeFile} disabled={!code && !activeId} aria-label={activeId ? "Delete file" : "Clear editor"} title={activeId ? "Delete file" : "Clear editor"}>
                <Trash2 size={15} />
              </button>
            </div>
            <div className="ws-sub">
              {language && <span className="ws-chip">{language}</span>}
              <span className="ws-meta">{lines} {lines === 1 ? "line" : "lines"} · {code.length.toLocaleString()}/{MAX_CODE.toLocaleString()}</span>
              <span className="ws-spacer" />
              {!ready ? <span className="ws-status"><Loader2 size={13} className="spin" />Loading your files…</span> : status && (
                <span className={`ws-status ${saveState}`} role="status">
                  {status[1]}{status[0]}
                  {saveState === "error" && <button type="button" onClick={() => save()}>Retry</button>}
                </span>
              )}
            </div>
            {filesOpen && (
              <ul className="ws-filelist" aria-label="Saved files">
                {files.length === 0 && <li className="empty">No saved files yet. Your code is saved here automatically as you type.</li>}
                {files.map((file) => (
                  <li key={file.id}>
                    <button type="button" className={file.id === activeId ? "active" : ""} onClick={() => openFile(file.id)}>
                      <span className="n">{file.name}</span>
                      <span className="t">{formatTime(file.updatedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <CodeEditor value={code} onChange={setCode} onLanguage={onLanguage} readOnly={!ready}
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
                  <CodePreview key={preview.run} code={code} />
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
                      <button type="button" className="code-action" onClick={useResult}>Move code to editor</button>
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
