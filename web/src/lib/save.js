import { downloadText, saveBlob } from "./history.js";

export function tableToCsv(table) {
  const cell = (el) => {
    let text = el.textContent.trim();
    if (/^[=+@\t]|^-(?![\d.])/.test(text)) text = `'${text}`; // stop spreadsheet formula injection
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [...table.rows].map((row) => [...row.cells].map(cell).join(","));
  return downloadText("table.csv", `\ufeff${rows.join("\r\n")}`, "text/csv");
}

// Saves a drawing as PNG; falls back to SVG if the browser will not rasterise it.
export function saveImage(svg, name = "diagram") {
  const copy = svg.cloneNode(true);
  const box = svg.viewBox.baseVal?.width ? svg.viewBox.baseVal : svg.getBoundingClientRect();
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", box.width);
  copy.setAttribute("height", box.height);
  copy.style.color = getComputedStyle(svg).color;
  copy.style.font = "11px sans-serif";
  copy.querySelectorAll("text").forEach((t) => { if (!t.getAttribute("fill") && svg.parentElement.matches(".chart")) t.setAttribute("fill", "currentColor"); });
  const source = new XMLSerializer().serializeToString(copy);
  const fallback = () => downloadText(`${name}.svg`, source, "image/svg+xml");
  const img = new Image();
  img.onerror = fallback;
  img.onload = () => {
    try {
      const canvas = Object.assign(document.createElement("canvas"), { width: box.width * 2, height: box.height * 2 });
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
      if (svg.closest(".smiles")) ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => (png ? saveBlob(`${name}.png`, png) : fallback()), "image/png");
    } catch { fallback(); }
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}
