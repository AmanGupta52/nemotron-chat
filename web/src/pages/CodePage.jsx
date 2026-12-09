import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, BookOpen, Check, Copy, Eye, EyeOff, RefreshCw, Sparkles, Square, Trash2, X } from "lucide-react";
import Markdown from "../components/Markdown.jsx";
import CodePreview from "../components/CodePreview.jsx";
import CodeEditor from "../components/CodeEditor.jsx";
import { apiFetch, CHAT_API } from "../auth/api.js";
import { createId } from "../lib/history.js";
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
  const [code, setCode] = useState(state?.code?.slice(0, MAX_CODE) || "");
  const [detected, setDetected] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState("");
  const [preview, setPreview] = useState(null);
  const [codeCopied, copyCode] = useCopy();
  const [resultCopied, copyResult] = useCopy();
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);

  const web = isHtml(code);
  const language = web ? "HTML" : languageLabel(detected);
  const lines = code ? code.split("\n").length : 0;

  let modelName = "";
  try { modelName = JSON.parse(localStorage.getItem("nemotron-workbench-model"))?.modelId?.split("/").pop() || ""; } catch { /* none */ }

  const run = async (name) => {
    let selection;
    try { selection = JSON.parse(localStorage.getItem("nemotron-workbench-model")); } catch { /* none */ }
    if (!selection?.modelId) { setResult("Choose a model on the chat screen first."); return; }
    abort.current = new AbortController();
    setBusy(true);
    setTask(name);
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
          messages: [{ role: "user", content: `${TASKS[name]}\n\n${code}` }],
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

  // Join HTML, CSS and JS code blocks from the answer into one page.
  const useResult = () => {
    const blocks = [...result.matchAll(/```(\w*)[^\n]*\n([\s\S]*?)```/g)];
    if (!blocks.length) return;
    const pageBlocks = blocks.filter((b) => /^(html|css|js|javascript)$/i.test(b[1]));
    setCode((pageBlocks.length ? pageBlocks.map(([, lang, body]) => (
      /css/i.test(lang) ? `<style>\n${body}</style>` : /^j/i.test(lang) ? `<script>\n${body}</script>` : body
    )).join("\n") : blocks[0][2]).slice(0, MAX_CODE));
  };

  const clear = () => { abort.current?.abort(); setCode(""); setResult(""); setPreview(null); };
  const onLanguage = useCallback((lang) => setDetected(lang), []);
  const showPreview = web && preview;
  const hasOutput = Boolean(result) || busy || Boolean(showPreview);

  return (
    <main className="ws-page">
      <div className="ws-shell">
        <header className="ws-top">
          <Link to="/chat" className="ws-back"><ArrowLeft size={16} />Back to chat</Link>
          <div className="ws-title">
            <h1>Coding workspace</h1>
            <p>Write or paste code, then generate, explain{web ? " or preview it" : ""}.</p>
          </div>
        </header>

        <div className={`ws-grid${hasOutput ? " split" : ""}`}>
          <section className="ws-card" aria-label="Editor">
            <div className="ws-head">
              <span className="ws-dots" aria-hidden="true"><i /><i /><i /></span>
              {language && <span className="ws-chip">{language}</span>}
              <span className="ws-meta">{lines} {lines === 1 ? "line" : "lines"} · {code.length.toLocaleString()}/{MAX_CODE.toLocaleString()}</span>
              <span className="ws-spacer" />
              <button type="button" className="ws-iconbtn" onClick={() => copyCode(code)} disabled={!code} aria-label="Copy code" title="Copy code">
                {codeCopied ? <Check size={15} /> : <Copy size={15} />}
              </button>
              <button type="button" className="ws-iconbtn" onClick={clear} disabled={!code && !result} aria-label="Clear editor" title="Clear">
                <Trash2 size={15} />
              </button>
            </div>
            <CodeEditor value={code} onChange={setCode} onLanguage={onLanguage} placeholder="Paste code here, or describe what you want to build…" />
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
                    <button type="button" className="ws-iconbtn" onClick={() => setPreview(null)} aria-label="Close preview" title="Close"><X size={16} /></button>
                  </div>
                  <CodePreview key={preview.run} code={code} />
                </section>
              )}
              {(result || busy) && (
                <section className="ws-card" aria-label="AI response">
                  <div className="ws-head">
                    <Sparkles size={15} /><span>{task === "explain" ? "Explanation" : "Generated code"}</span>
                    {modelName && <span className="ws-meta">{modelName}</span>}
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
    </main>
  );
}
