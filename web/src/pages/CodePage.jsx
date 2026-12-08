import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Markdown from "../components/Markdown.jsx";
import CodeEditor from "../components/CodeEditor.jsx";
import { sideBySide } from "../lib/diff.js";
import { apiFetch, CHAT_API } from "../auth/api.js";
import { createId } from "../lib/history.js";
import { readDelta, readEvents } from "../lib/stream.js";
import { splitThink } from "../lib/think.js";

const TASKS = {
  "Generate code": "Write code for this request:",
  "Explain": "Explain this code step by step:",
  "Find bugs": "Find bugs in this code, explain each and give the fix:",
  "Refactor": "Refactor this code without changing behaviour:",
  "Project structure": "Propose a project folder structure with starter files for:",
};

export default function CodePage() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const abort = useRef(null);
  const frame = useRef(null);
  const [logs, setLogs] = useState([]);
  const [original, setOriginal] = useState("");
  const [diff, setDiff] = useState(null);
  useEffect(() => {
    const onMessage = (event) => {
      // Accept messages from our own preview frame only.
      if (event.source !== frame.current?.contentWindow || typeof event.data?.log !== "string") return;
      setLogs((list) => [...list.slice(-99), event.data.log.slice(0, 500)]);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Added on one line after any doctype, so error line numbers still match the editor.
  const runPreview = () => {
    const hook = `<script>(()=>{const s=(t,a)=>parent.postMessage({log:t+": "+a.map(String).join(" ")},"*");for(const k of["log","warn","error"]){const o=console[k];console[k]=(...a)=>{s(k,a);o(...a)}}addEventListener("error",e=>s("error",[e.message,"(line "+e.lineno+")"]));addEventListener("unhandledrejection",e=>s("error",[e.reason]))})()</script>`;
    const doctype = code.match(/^\s*<!doctype[^>]*>/i)?.[0] || "";
    setLogs([]);
    setPreview({ html: doctype + hook + code.slice(doctype.length), run: Date.now() });
  };
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (task) => {
    let selection;
    try { selection = JSON.parse(localStorage.getItem("nemotron-workbench-model")); } catch { /* none */ }
    if (!selection?.modelId) { setResult("Choose a model on the chat screen first."); return; }
    abort.current = new AbortController();
    setBusy(true);
    setResult("");
    setDiff(null);
    setOriginal(task === "Refactor" || task === "Find bugs" ? code : "");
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
          messages: [{ role: "user", content: `${TASKS[task]}\n\n${code}` }],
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
    const web = blocks.filter((b) => /^(html|css|js|javascript)$/i.test(b[1]));
    setCode(web.length ? web.map(([, lang, body]) => (
      /css/i.test(lang) ? `<style>\n${body}</style>` : /^j/i.test(lang) ? `<script>\n${body}</script>` : body
    )).join("\n") : blocks[0][2]);
  };

  const compare = () => {
    const block = result.match(/```\w*[^\n]*\n([\s\S]*?)```/);
    if (block) setDiff(sideBySide(original, block[1]));
  };

  return (
    <main className="tool-page">
      <Link to="/chat">← Back to chat</Link>
      <h1>Coding workspace</h1>
      <CodeEditor value={code} onChange={setCode} placeholder="Paste code, describe what to build, or write HTML/CSS/JS" />
      <div className="tool-row">
        {Object.keys(TASKS).map((task) => <button key={task} className="btn ghost" disabled={busy || !code.trim()} onClick={() => run(task)}>{task}</button>)}
        <button className="btn primary" disabled={!code.trim()} onClick={runPreview}>Preview HTML/CSS/JS</button>
        {busy && <button className="btn ghost" onClick={() => abort.current?.abort()}>Stop</button>}
      </div>
      {preview && <>
        <iframe key={preview.run} ref={frame} title="Preview" sandbox="allow-scripts" srcDoc={preview.html} />
        <pre className="console" aria-label="Preview console">{logs.join("\n") || "Console: no messages"}</pre>
      </>}
      {result && <>
        <Markdown content={result} />
        {!busy && result.includes("```") && <button className="btn ghost" onClick={useResult}>Move code to editor</button>}
        {!busy && original && result.includes("```") && <button className="btn ghost" onClick={compare}>Compare old and new</button>}
        {diff && (
          <div className="diff">
            <table>
              <thead><tr><th>Old</th><th>New (first code block)</th></tr></thead>
              <tbody>{diff.map(([left, right, changed], index) => (
                <tr key={index} className={changed ? "changed" : ""}><td>{left}</td><td>{right}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </>}
    </main>
  );
}
