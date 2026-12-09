import React, { useEffect, useMemo } from "react";
import hljs from "highlight.js/lib/common";

const LANGUAGES = ["javascript", "typescript", "xml", "css", "python", "java", "cpp", "c", "csharp", "go", "rust", "php", "sql", "bash", "json"];

// A textarea laid over highlighted text. highlight.js escapes the code, so the HTML is safe to inject.
export default function CodeEditor({ value, onChange, placeholder, onLanguage }) {
  const result = useMemo(() => (value.trim() ? hljs.highlightAuto(value, LANGUAGES) : { value: "", language: "" }), [value]);
  useEffect(() => { onLanguage?.(result.language || ""); }, [result.language, onLanguage]);
  const numbers = value.split("\n").map((_, index) => index + 1).join("\n");

  // Tab inserts two spaces instead of leaving the editor.
  const onKeyDown = (event) => {
    if (event.key !== "Tab" || event.shiftKey) return;
    event.preventDefault();
    const { selectionStart: start, selectionEnd: end } = event.target;
    onChange(`${value.slice(0, start)}  ${value.slice(end)}`);
    requestAnimationFrame(() => { event.target.selectionStart = start + 2; event.target.selectionEnd = start + 2; });
  };

  return (
    <div className="editor">
      <pre className="editor-lines" aria-hidden="true">{numbers}</pre>
      <div className="editor-body">
        <pre aria-hidden="true" className="hljs" dangerouslySetInnerHTML={{ __html: `${result.value}\n ` }} />
        <textarea aria-label="Code or request" wrap="off" spellCheck={false} autoCapitalize="off" maxLength={15000}
          value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
      </div>
    </div>
  );
}
