import { randomUUID } from "node:crypto";
import { getDb } from "./lib/db.js";
import { HttpError, requireAuth, requireSameOrigin, withCors } from "./lib/security.js";
import { getMemory, MAX_MEMORIES, PROFILE_FIELDS } from "./lib/memory.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const clean = (value, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : "");

async function handler(req) {
  try {
    if (req.method !== "GET") requireSameOrigin(req);
    const { user } = await requireAuth(req);
    const db = await getDb();
    const store = db.collection("userMemory");
    const filter = { _id: user._id };
    const url = new URL(req.url);
    const body = ["POST", "PATCH"].includes(req.method) ? (await req.json().catch(() => null)) || {} : {};

    if (req.method === "POST") {
      const text = clean(body.text);
      if (!text) throw new HttpError(400, "Write something to remember.");
      if ((await getMemory(db, user._id)).memories.length >= MAX_MEMORIES) throw new HttpError(400, "Memory is full. Delete some entries first.");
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
