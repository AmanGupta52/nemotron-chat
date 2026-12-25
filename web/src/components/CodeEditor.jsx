import React, { useEffect, useMemo } from "react";
import hljs from "highlight.js/lib/common";

const LANGUAGES = ["javascript", "typescript", "xml", "css", "python", "java", "cpp", "c", "csharp", "go", "rust", "php", "sql", "bash", "json"];

// Short snippets confuse automatic detection (a small Java class looks like TypeScript), so check for telltale code first.
const HINTS = [
  ["java", /\b(public\s+(static\s+)?(final\s+)?(class|interface|enum)\b|System\.out\.print|public static void main)/],
  ["cpp", /#include\s*<[\w./]+>|\bstd::|\bcout\s*<</],
  ["csharp", /\busing System\b|\bConsole\.Write(Line)?\(/],
  ["python", /^\s*(def \w+\(.*\):|from \w+ import |import \w+\s*$)/m],
];
const detect = (value) => {
  const hint = HINTS.find(([, pattern]) => pattern.test(value));
  return hint ? hljs.highlight(value, { language: hint[0], ignoreIllegals: true }) : hljs.highlightAuto(value, LANGUAGES);
};

// A textarea laid over highlighted text. highlight.js escapes the code, so the HTML is safe to inject.
export default function CodeEditor({ value, onChange, placeholder, onLanguage, readOnly = false, maxLength = 15000 }) {
  const result = useMemo(() => (value.trim() ? detect(value) : { value: "", language: "" }), [value]);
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
        <textarea aria-label="Code or request" wrap="off" spellCheck={false} autoCapitalize="off" maxLength={maxLength}
          value={value} placeholder={placeholder} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
      </div>
    </div>
  );
}
