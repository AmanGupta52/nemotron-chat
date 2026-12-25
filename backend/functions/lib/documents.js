const TEXT_EXT = /\.(txt|md|csv|json|xml|ya?ml|html?|css|jsx?|mjs|tsx?|py|java|kt|c|h|cpp|cs|go|rs|rb|php|swift|sql|sh|toml|ini|log)$/i;
export const MAX_DOC_BYTES = 300_000;
export const MAX_DOC_CHARS = 12_000;

export const MAX_OFFICE_BYTES = 10 * 1024 * 1024;
export const MAX_OFFICE_CHARS = 40_000;
const officeType = (name) => /\.(pdf|docx)$/i.exec(name || "")?.[1].toLowerCase();

async function officeText(type, bytes) {
  if (type === "docx") {
    const { default: mammoth } = await import("mammoth");
    return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
  }
  const { extractText, getDocumentProxy } = await import("unpdf");
  return (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true })).text;
}

export const isTextFile = (file) => TEXT_EXT.test(file?.name || "") || String(file?.mime || "").startsWith("text/");

export async function readTextFile(file, fetcher = fetch) {
  const office = officeType(file?.name);
  if (office) {
    if (file.size > MAX_OFFICE_BYTES) return "";
    try {
      const response = await fetcher(file.url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) return "[The file could not be downloaded from storage. Tell the user.]";
      const text = (await officeText(office, await response.arrayBuffer())).trim();
      if (!text) return "[No readable text in this file; it may be a scan. Tell the user.]";
      return text.length > MAX_OFFICE_CHARS ? `${text.slice(0, MAX_OFFICE_CHARS)}\n[File cut off here]` : text;
    } catch {
      return "[The file could not be read. Tell the user.]";
    }
  }
  if (!isTextFile(file) || file.size > MAX_DOC_BYTES) return "";
  try {
    const response = await fetcher(file.url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return "";
    const text = await response.text();
    if (text.includes("\0")) return ""; // binary file with a text-like name
    return text.length > MAX_DOC_CHARS ? `${text.slice(0, MAX_DOC_CHARS)}\n[File cut off here]` : text;
  } catch {
    return "";
  }
}
