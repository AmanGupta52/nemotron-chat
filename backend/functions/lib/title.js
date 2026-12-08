import { splitThink } from "./think.js";

export async function generateTitle(endpoint, apiKey, provider, model, text) {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(8_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, max_tokens: 800, temperature: 0.2,
        messages: [{ role: "user", content: `Reply with only a 3-6 word title for a chat that starts with:\n\n${text.slice(0, 600)}` }],
        ...(provider === "openrouter" ? { provider: { allow_fallbacks: false, max_price: { prompt: 0, completion: 0 } } } : {}),
      }),
    });
    if (!response.ok) return "";
    const raw = (await response.json())?.choices?.[0]?.message?.content || "";
    return splitThink(raw).answer.trim().split("\n")[0].replace(/^["'#*\s]+|["'*.\s]+$/g, "").slice(0, 80);
  } catch {
    return ""; // keep the first-message title
  }
}
