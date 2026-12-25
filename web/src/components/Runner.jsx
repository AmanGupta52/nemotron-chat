// Runs JavaScript or Python in a worker inside a sandboxed iframe, so the code cannot
// reach the app's login, storage or API cookies. Python is Pyodide from jsDelivr.
import React, { useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";

export const runnable = (lang) => (/^(js|javascript)$/i.test(lang) ? "js" : /^(py|python)$/i.test(lang) ? "py" : "");

const WORKER = `onmessage = async ({ data: { code, kind } }) => {
  const out = (text) => postMessage({ text: String(text) });
  const show = (v) => { try { return typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } };
  for (const k of ["log", "info", "warn", "error"]) console[k] = (...a) => out(a.map(show).join(" "));
  try {
    if (kind === "py") {
      out("Loading Python…");
      importScripts("https://cdn.jsdelivr.net/pyodide/v0.28.3/full/pyodide.js");
      const py = await loadPyodide();
      py.setStdout({ batched: out }); py.setStderr({ batched: out });
      await py.loadPackagesFromImports(code);
      postMessage({ started: true });
      await py.runPythonAsync(code);
    } else {
      postMessage({ started: true });
      await new (Object.getPrototypeOf(async () => {}).constructor)(code)();
    }
  } catch (e) { out(e); }
  postMessage({ done: true });
};`;
const PAGE = `<script>onmessage = (e) => {
  const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER)}])));
  w.onmessage = (m) => parent.postMessage(m.data, "*");
  w.onerror = (x) => parent.postMessage({ text: x.message, done: true }, "*");
  w.postMessage(e.data);
};</script>`;

export default function Runner({ code, kind }) {
  const [job, setJob] = useState(0);
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState([]);
  const frame = useRef(null);
  const timer = useRef(0);
  const stop = (note) => {
    window.clearTimeout(timer.current);
    setJob(0); setRunning(false);
    if (note) setLines((l) => [...l, note]);
  };
  const limit = (ms) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => stop("Stopped: time limit reached."), ms);
  };

  useEffect(() => {
    const onMessage = ({ source, data }) => {
      if (!frame.current || source !== frame.current.contentWindow) return;
      if (typeof data?.text === "string") setLines((l) => [...l.slice(-199), data.text.slice(0, 2000)]);
      if (data?.started) limit(20000);
      if (data?.done) { setRunning(false); setLines((l) => (l.length ? l : ["Finished with no output."])); }
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); window.clearTimeout(timer.current); };
  }, []);

  return (
    <>
      <button type="button" className="code-action" onClick={running ? () => stop("Stopped.") : () => { setLines([]); setRunning(true); setJob(Date.now()); limit(90000); }}>
        {running ? <Square size={14} /> : <Play size={14} />}{running ? "Stop" : "Run"}
      </button>
      {job > 0 && <iframe key={job} ref={frame} title="Code runner" hidden sandbox="allow-scripts" srcDoc={PAGE}
        onLoad={(e) => e.target.contentWindow.postMessage({ code, kind }, "*")} />}
      {lines.length > 0 && <pre className="run-output" aria-label="Output">{lines.join("\n")}</pre>}
    </>
  );
}
