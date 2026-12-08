import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import CodePreview from "./CodePreview.jsx";

const TASKS = {
  Explain: "Explain this code step by step:",
  "Find bugs": "Find bugs in this code, explain each and give the fix:",
  Refactor: "Refactor this code without changing behaviour:",
  "Project structure": "Propose a project folder structure with starter files based on this code:",
};

export default function CodeActions({ code, language }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState(false);
  const lang = language.toLowerCase();
  const page = lang === "css" ? `<style>${code}</style>` : /^(js|javascript)$/.test(lang) ? `<script>${code}</script>` : code;
  const ask = (task) => window.dispatchEvent(new CustomEvent("code-action", { detail: `${TASKS[task]}\n\n\`\`\`${lang}\n${code}\n\`\`\`` }));
  return (
    <>
      <div className="code-actions">
        {/^(html|css|js|javascript|xml|svg)$/.test(lang) && <button type="button" onClick={() => setPreview((on) => !on)}>{preview ? "Close preview" : "Preview"}</button>}
        {Object.keys(TASKS).map((task) => <button type="button" key={task} onClick={() => ask(task)}>{task}</button>)}
        <button type="button" onClick={() => navigate("/code", { state: { code } })}>Edit in workspace</button>
      </div>
      {preview && <CodePreview code={page} />}
    </>
  );
}
