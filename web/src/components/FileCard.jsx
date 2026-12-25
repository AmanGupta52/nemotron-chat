// A long code or document block is shown in chat as a named file that opens in the side panel.
import React from "react";
import { Download, FileText } from "lucide-react";
import { edits, openPanel } from "./SidePanel.jsx";
import { downloadText } from "../lib/history.js";

const DEFAULTS = { html: "index.html", css: "styles.css", javascript: "script.js", js: "script.js", python: "main.py", py: "main.py", java: "Main.java", cpp: "main.cpp", c: "main.c", json: "data.json", sql: "query.sql", typescript: "main.ts", jsx: "App.jsx", markdown: "document.md", md: "document.md" };

export function fileName(code, language) {
  const fallback = DEFAULTS[language] || "file.txt";
  // A first-line comment naming the file wins: "// app.js", "# main.py", "<!-- page.html -->"
  const named = code.split("\n", 1)[0].match(/^\s*(?:\/\/|#|\/\*|<!--)\s*([\w-]+\.[A-Za-z]{1,5})\s*(?:\*\/|-->)?\s*$/);
  if (named) return named[1];
  const title = /^html?$/.test(language) ? code.match(/<title>([^<]+)<\/title>/i)?.[1]
    : /^(md|markdown)$/.test(language) ? code.match(/^#{1,3}\s+(.+)$/m)?.[1] : "";
  const slug = (title || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  return slug ? `${slug}.${fallback.split(".").pop()}` : fallback;
}

export default function FileCard({ code, language, ready }) {
  const name = fileName(code, language);
  const open = () => openPanel(code, /^(md|markdown)$/.test(language) ? "markdown" : language, name);
  return (
    <div className="file-card">
      <button type="button" className="file-open" onClick={open} disabled={!ready}>
        <FileText size={20} />
        <span><b>{name}</b><small>{ready ? "Open in side panel" : "Writing…"}</small></span>
      </button>
      {ready && <button type="button" className="ws-iconbtn" onClick={() => downloadText(name, edits.get(code) ?? code, "text/plain")} aria-label={`Download ${name}`} title="Download"><Download size={16} /></button>}
    </div>
  );
}
