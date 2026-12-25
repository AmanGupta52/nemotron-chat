// Draws ```mermaid, ```chart and ```smiles blocks. While an answer is still streaming
// (or if the block is invalid) the original code block is shown instead.
import React, { useEffect, useState } from "react";

import { saveImage } from "../lib/save.js";

const SaveButton = () => <button type="button" className="code-action md-save" onClick={(e) => saveImage(e.currentTarget.parentElement.querySelector("svg"))}>Download image</button>;
const COLORS = ["#2f9e6e", "#4c6ef5", "#f08c00", "#e03131", "#9c36b5", "#1098ad", "#868e96", "#d6336c"];
let seq = 0;

async function drawMermaid(code) {
  const { default: mermaid } = await import("mermaid"); // large, so loaded only when needed
  const theme = document.documentElement.dataset.theme;
  const dark = theme ? theme === "dark" : window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, htmlLabels: false, flowchart: { htmlLabels: false }, theme: dark ? "dark" : "default" });
  await mermaid.parse(code);
  return (await mermaid.render(`mmd-${++seq}`, code)).svg;
}

async function drawSmiles(code) {
  const { default: SmilesDrawer } = await import("smiles-drawer");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  await new Promise((resolve, reject) => SmilesDrawer.parse(code.trim(), (tree) => {
    new SmilesDrawer.SvgDrawer({ width: 320, height: 240 }).draw(tree, svg, "light");
    resolve();
  }, reject));
  return svg.outerHTML;
}

function readChart(code) {
  try {
    const c = JSON.parse(code);
    const ok = ["bar", "line", "pie"].includes(c.type) && c.labels?.length > 0 && c.labels.length <= 50
      && c.series?.length > 0 && c.series.every((s) => s.data?.length === c.labels.length && s.data.every(Number.isFinite));
    if (!ok || (c.type === "pie" && (c.series[0].data.some((v) => v < 0) || !c.series[0].data.some((v) => v > 0)))) return null;
    return c;
  } catch { return null; }
}

function Chart({ type, title, labels, series }) {
  const pie = type === "pie";
  const all = series.flatMap((s) => s.data);
  const max = Math.max(0, ...all), min = Math.min(0, ...all);
  const y = (v) => 10 + ((max - v) / (max - min || 1)) * 180;
  const step = 440 / labels.length;
  const total = series[0].data.reduce((a, b) => a + b, 0);
  let turn = 0;
  const point = (t, r = 95) => `${240 + r * Math.sin(t * 2 * Math.PI)} ${110 - r * Math.cos(t * 2 * Math.PI)}`;
  const legend = pie ? labels.map((l, i) => `${l}: ${series[0].data[i]}`) : series.map((s) => s.name).filter(Boolean);
  return (
    <figure className="viz chart">
      {title && <figcaption>{title}</figcaption>}
      <svg viewBox="0 0 480 220" role="img" aria-label={title || `${type} chart`}>
        {pie ? series[0].data.map((v, i) => {
          const from = turn, share = v / total; turn += share;
          if (!share) return null;
          if (share > 0.999) return <circle key={i} cx="240" cy="110" r="95" fill={COLORS[i % 8]} />;
          return <path key={i} fill={COLORS[i % 8]} d={`M240 110 L${point(from)} A95 95 0 ${share > 0.5 ? 1 : 0} 1 ${point(turn)} Z`} />;
        }) : (
          <>
            <line x1="35" x2="475" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".4" />
            <text x="30" y="14" textAnchor="end">{max}</text>
            <text x="30" y={y(min) + 4} textAnchor="end">{min}</text>
            {series.map((s, k) => type === "bar"
              ? s.data.map((v, i) => {
                const w = (step * 0.7) / series.length;
                return <rect key={`${k}-${i}`} x={35 + i * step + step * 0.15 + k * w} width={w} y={Math.min(y(v), y(0))} height={Math.abs(y(v) - y(0))} fill={COLORS[k % 8]}><title>{`${labels[i]}: ${v}`}</title></rect>;
              })
              : <polyline key={k} fill="none" stroke={COLORS[k % 8]} strokeWidth="2.5" points={s.data.map((v, i) => `${35 + (i + 0.5) * step},${y(v)}`).join(" ")} />)}
            {labels.map((l, i) => i % Math.ceil(labels.length / 8) === 0 && <text key={i} x={35 + (i + 0.5) * step} y="212" textAnchor="middle">{String(l).slice(0, 10)}</text>)}
          </>
        )}
      </svg>
      {legend.length > 0 && <ul>{legend.map((l, i) => <li key={i}><i style={{ background: COLORS[i % 8] }} />{l}</li>)}</ul>}
      <SaveButton />
    </figure>
  );
}

export default function Visual({ language, code, children }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    setSvg("");
    if (language === "chart") return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const out = await (language === "mermaid" ? drawMermaid(code) : drawSmiles(code));
        if (!cancelled) setSvg(out);
      } catch { /* keep showing the code */ }
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [language, code]);

  if (language === "chart") {
    const chart = readChart(code);
    return chart ? <Chart {...chart} /> : children;
  }
  if (!svg) return children;
  return (
    <figure className={`viz ${language}`}>
      <div dangerouslySetInnerHTML={{ __html: svg }} />
      <SaveButton />
    </figure>
  );
}
