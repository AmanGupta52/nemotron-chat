// FreeModel (https://freemodel.in) - an OpenAI-compatible gateway. Docs: https://freemodel.in/docs
//   Base URL : https://freemodel.in/v1      (override with FREEMODEL_BASE_URL)
//   Auth     : Authorization: Bearer fm_...  (create a key in Dashboard -> API Keys)
//   Models   : GET {base}/models             (the key needs the "models:read" scope)
//   Chat     : POST {base}/chat/completions  (the key needs the "inference" scope)
const DEFAULT_BASE_URL = "https://freemodel.in/v1";
const CACHE_MS = 10 * 60_000;
const MAX_MODELS = 120;

export function freemodelBaseUrl() {
  const raw = (process.env.FREEMODEL_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return /^https:\/\//i.test(raw) ? raw : DEFAULT_BASE_URL;
}

export const freemodelChatEndpoint = () => `${freemodelBaseUrl()}/chat/completions`;

// Used when no key is set or the live catalog cannot be reached, so the tab is never empty.
// These ids come from the FreeModel documentation examples.
export const FREEMODEL_FALLBACK = [
  {
    id: "deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash",
    description: "Fast reasoning and coding for everyday tasks.",
    vision: false,
  },
  {
    id: "gpt-6-luna",
    name: "GPT-6 Luna",
    description: "General-purpose assistant for writing, coding and analysis.",
    vision: false,
  },
].map((model) => ({ ...model, provider: "freemodel" }));

const NON_CHAT = /embed|rerank|moderation|whisper|tts|speech|transcri|dall-?e|image-gen|diffusion|flux|sdxl/i;
const VISION = /-vl\b|-vl-|vision|multimodal|pixtral|llava|omni|4o\b/i;

function prettyName(id) {
  return id
    .split("/").pop()
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b(Gpt|Glm|Vl|Llm)\b/g, (w) => w.toUpperCase());
}

function supportsImages(model) {
  const modalities = model?.architecture?.input_modalities || model?.input_modalities || model?.modalities;
  if (Array.isArray(modalities)) return modalities.includes("image");
  if (model?.capabilities?.vision === true || model?.supports_vision === true) return true;
  return VISION.test(String(model?.id || ""));
}

let cache = null;
let cacheExpiresAt = 0;

export async function getFreemodelModels({ forceRefresh = false } = {}) {
  const key = process.env.FREEMODEL_API_KEY;
  if (!key) return FREEMODEL_FALLBACK;
  if (!forceRefresh && cache && Date.now() < cacheExpiresAt) return cache;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${freemodelBaseUrl()}/models`, {
      signal: controller.signal,
      headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
    });
    if (!response.ok) throw new Error(`FreeModel catalog returned HTTP ${response.status}.`);
    const payload = await response.json();
    const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];

    const seen = new Set();
    const models = rows
      .filter((model) => typeof model?.id === "string" && model.id && !NON_CHAT.test(model.id))
      .filter((model) => (seen.has(model.id) ? false : seen.add(model.id)))
      .slice(0, MAX_MODELS)
      .map((model) => {
        const context = Number(model.context_length ?? model.context_window ?? model.max_context);
        return {
          id: model.id,
          name: typeof model.name === "string" && model.name ? model.name : prettyName(model.id),
          description: typeof model.description === "string" && model.description
            ? model.description
            : (typeof model.owned_by === "string" ? model.owned_by : ""),
          contextLength: Number.isFinite(context) && context > 0 ? context : null,
          vision: supportsImages(model),
          provider: "freemodel",
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    if (!models.length) throw new Error("FreeModel returned an empty model catalog.");
    cache = models;
    cacheExpiresAt = Date.now() + CACHE_MS;
    return cache;
  } catch {
    // Keep the chat usable with the documented models and retry shortly.
    cache = FREEMODEL_FALLBACK;
    cacheExpiresAt = Date.now() + 30_000;
    return cache;
  } finally {
    clearTimeout(timeoutId);
  }
}
