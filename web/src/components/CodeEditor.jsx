import React, { useMemo } from "react";
import hljs from "highlight.js/lib/common";

// A textarea laid over highlighted text. highlight.js escapes the code, so the HTML is safe to inject.
export default function CodeEditor({ value, onChange, placeholder }) {
  const html = useMemo(() => hljs.highlightAuto(value, ["javascript", "xml", "css", "python", "java", "json"]).value, [value]);
  const numbers = value.split("\n").map((_, index) => index + 1).join("\n");
  return (
    <div className="editor">
      <pre className="editor-lines" aria-hidden="true">{numbers}</pre>
      <div className="editor-body">
        <pre aria-hidden="true" className="hljs" dangerouslySetInnerHTML={{ __html: `${html}\n ` }} />
        <textarea aria-label="Code or request" wrap="off" spellCheck={false} autoCapitalize="off" maxLength={15000}
          value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      </div>
    </div>
  );
}
