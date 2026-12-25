import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Eye, EyeOff, SquarePen } from "lucide-react";
import Runner, { runnable } from "./Runner.jsx";
import { openPanel } from "./SidePanel.jsx";
import CodePreview from "./CodePreview.jsx";

// Only a web page can be shown in the preview frame; Java, C++, Python and the like cannot.
const canPreview = (language) => /^(html|htm)$/.test(language);

export default function CodeActions({ code, language }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState(false);
  const lang = (language || "").toLowerCase();
  const explain = () => window.dispatchEvent(new CustomEvent("code-action", {
    detail: `Explain this code step by step:\n\n\`\`\`${lang}\n${code}\n\`\`\``,
  }));
  return (
    <>
      <div className="code-actions">
        {canPreview(lang) && (
          <button type="button" className={`code-action primary${preview ? " active" : ""}`} onClick={() => setPreview((on) => !on)} aria-pressed={preview}>
            {preview ? <EyeOff size={14} /> : <Eye size={14} />}
            {preview ? "Close preview" : "Preview"}
          </button>
        )}
        {runnable(lang) && <Runner code={code} kind={runnable(lang)} />}
        <button type="button" className="code-action" onClick={() => openPanel(code, lang || "text")}>Open in side panel</button>
        <button type="button" className="code-action" onClick={explain}><BookOpen size={14} />Explain</button>
        <button type="button" className="code-action" onClick={() => navigate("/code", { state: { code } })}><SquarePen size={14} />Edit in workspace</button>
      </div>
      {preview && <CodePreview code={code} />}
    </>
  );
}
