const TEXT_EXT = /\.(txt|md|csv|json|xml|ya?ml|html?|css|jsx?|mjs|tsx?|py|java|kt|c|h|cpp|cs|go|rs|rb|php|swift|sql|sh|toml|ini|log)$/i;
export const MAX_DOC_BYTES = 300_000;
export const MAX_DOC_CHARS = 12_000;

export const isTextFile = (file) => TEXT_EXT.test(file?.name || "") || String(file?.mime || "").startsWith("text/");

export async function readTextFile(file, fetcher = fetch) {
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
