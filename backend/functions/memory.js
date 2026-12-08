import { randomUUID } from "node:crypto";
import { getDb } from "./lib/db.js";
import { HttpError, requireAuth, requireSameOrigin, withCors } from "./lib/security.js";
import { enforceChatLimit } from "./chat.js";
import { getFreeModels, getNvidiaModels } from "./lib/openrouter.js";
import { freemodelChatEndpoint, getFreemodelModels } from "./lib/freemodel.js";
import { splitThink } from "./lib/think.js";
import { getMemory, hasSecret, MAX_MEMORIES, parseSuggestions, PROFILE_FIELDS, SUGGEST_PROMPT } from "./lib/memory.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const clean = (value, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : "");

const PROVIDERS = {
  nvidia: ["NVIDIA_API_KEY", getNvidiaModels, () => "https://integrate.api.nvidia.com/v1/chat/completions"],
  openrouter: ["OPENROUTER_API_KEY", getFreeModels, () => "https://openrouter.ai/api/v1/chat/completions"],
  freemodel: ["FREEMODEL_API_KEY", getFreemodelModels, freemodelChatEndpoint],
};

// Proposes facts only. Nothing is stored until the user presses Save.
async function suggest(db, userId, { text, provider, model }) {
  const state = await getMemory(db, userId);
  const message = clean(text, 2000);
  if (!state.enabled || !message || hasSecret(message) || !Object.hasOwn(PROVIDERS, provider)) return [];
  const [keyName, listModels, endpoint] = PROVIDERS[provider];
  const key = process.env[keyName];
  if (!key || !(await listModels()).some((item) => item.id === model)) return [];
  await enforceChatLimit(db, `suggest:${userId}`);
  const response = await fetch(endpoint(), {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model, max_tokens: 800, temperature: 0,
      messages: [{ role: "system", content: SUGGEST_PROMPT }, { role: "user", content: message }],
      ...(provider === "openrouter" ? { provider: { allow_fallbacks: false, max_price: { prompt: 0, completion: 0 } } } : {}),
    }),
  });
  if (!response.ok) return [];
  const raw = (await response.json())?.choices?.[0]?.message?.content || "";
  return parseSuggestions(splitThink(raw).answer, state.memories);
}

async function handler(req) {
  try {
    if (req.method !== "GET") requireSameOrigin(req);
    const { user } = await requireAuth(req);
    const db = await getDb();
    const store = db.collection("userMemory");
    const filter = { _id: user._id };
    const url = new URL(req.url);
    const body = ["POST", "PATCH"].includes(req.method) ? (await req.json().catch(() => null)) || {} : {};

    if (req.method === "POST" && body.action === "suggest") {
      return json({ suggestions: await suggest(db, user._id, body) });
    }
    if (req.method === "POST") {
      const text = clean(body.text);
      if (!text) throw new HttpError(400, "Write something to remember.");
      const { memories } = await getMemory(db, user._id);
      if (memories.some((item) => item.text.toLowerCase() === text.toLowerCase())) return json(await getMemory(db, user._id));
      if (memories.length >= MAX_MEMORIES) throw new HttpError(400, "Memory is full. Delete some entries first.");
      await store.updateOne(filter, { $push: { memories: { id: randomUUID(), text, createdAt: new Date() } } }, { upsert: true });
    } else if (req.method === "PATCH") {
      const set = {};
      if (typeof body.enabled === "boolean") set.enabled = body.enabled;
      if (body.profile) set.profile = Object.fromEntries(PROFILE_FIELDS.map((key) => [key, clean(body.profile[key])]));
      if (Object.keys(set).length) await store.updateOne(filter, { $set: set }, { upsert: true });
      if (typeof body.id === "string" && clean(body.text)) {
        await store.updateOne({ ...filter, "memories.id": body.id }, { $set: { "memories.$.text": clean(body.text) } });
      }
    } else if (req.method === "DELETE") {
      const id = url.searchParams.get("id");
      if (id) await store.updateOne(filter, { $pull: { memories: { id } } });
      else if (url.searchParams.get("all") === "1") await store.updateOne(filter, { $set: { memories: [], profile: {} } });
      else throw new HttpError(400, "Nothing selected to delete.");
    } else if (req.method !== "GET") throw new HttpError(405, "Method not allowed.");

    return json(await getMemory(db, user._id));
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("Memory request failed.", error?.name);
    return json({ error: "Memory is temporarily unavailable." }, 500);
  }
}
export default withCors(handler);
