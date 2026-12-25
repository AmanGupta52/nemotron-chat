import React, { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/contrib/mhchem"; // chemistry: \ce{2H2 + O2 -> 2H2O}
import "katex/dist/katex.min.css";
import { Check, Copy } from "lucide-react";
import { normalizeMath } from "../lib/math.js";
import { tableToCsv } from "../lib/save.js";
import FileCard from "./FileCard.jsx";
import Visual from "./Visual.jsx";
import CodeActions from "./CodeActions.jsx";
import "highlight.js/styles/github-dark.css";

function nodeText(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (React.isValidElement(node)) return nodeText(node.props.children);
  return "";
}

function CodeBlock({ children, onError, actions, files }) {
  const [copied, setCopied] = useState(false);
  const codeEl = React.Children.toArray(children).find(React.isValidElement);
  const language = codeEl?.props?.className?.match(/language-([\w-]+)/)?.[1] || "text";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(nodeText(children).replace(/\n$/, ""));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      onError?.("Clipboard access was blocked by your browser.");
    }
  };

  const block = (
    <div className="code-block">
      <div className="code-head">
        <span>{language}</span>
        <button type="button" onClick={copy} aria-label="Copy code">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>{children}</pre>
      {actions && <CodeActions code={nodeText(children).replace(/\n$/, "")} language={language} />}
    </div>
  );

  if (!["mermaid", "chart", "smiles"].includes(language)) {
    const source = nodeText(children).replace(/\n$/, "");
    const isFile = files && (/^(md|markdown)$/.test(language) || source.split("\n").length >= 15);
    return isFile ? <FileCard code={source} language={language} ready={actions} /> : block;
  }
  return <Visual language={language} code={nodeText(children)}>{block}</Visual>;
}

function Markdown({ content, onError, actions = false, files = false }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
        rehypePlugins={[rehypeSanitize, rehypeKatex, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          a: ({ node, children, ...props }) => (
            <a {...props} target="_blank" rel="noopener noreferrer">{children}</a>
          ),
          pre: ({ node, children }) => <CodeBlock onError={onError} actions={actions} files={files}>{children}</CodeBlock>,
          table: ({ node, children }) => (
            <>
              <div className="table-wrap"><table>{children}</table></div>
              <button type="button" className="code-action md-save" onClick={(e) => tableToCsv(e.currentTarget.previousElementSibling.querySelector("table"))}>Download CSV</button>
            </>
          ),
        }}
      >
        {normalizeMath(content)}
      </ReactMarkdown>
    </div>
  );
}

export default memo(Markdown);
