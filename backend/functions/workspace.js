import { randomUUID } from "node:crypto";
import { getDb } from "./lib/db.js";
import { HttpError, isValidId, requireAuth, requireSameOrigin, withCors } from "./lib/security.js";
import { MAX_FILES, parseFileInput, publicFile } from "./lib/workspace.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

// Files saved from the coding workspace: one document per file, always scoped to the signed-in user.
//   GET            list (no content)      GET ?id=   one file with its content
//   POST           create                 PATCH ?id= update name / content / language
//   DELETE ?id=    delete one file
async function handler(req) {
  try {
    if (req.method !== "GET") requireSameOrigin(req);
    const { user } = await requireAuth(req);
    const db = await getDb();
    const files = db.collection("workspaceFiles");
    const owner = { userId: user._id };
    const id = new URL(req.url).searchParams.get("id") || "";
    if (id && !isValidId(id)) throw new HttpError(400, "That file is not valid.");
    const body = ["POST", "PATCH"].includes(req.method) ? (await req.json().catch(() => null)) || {} : {};

    if (req.method === "GET") {
      if (id) {
        const doc = await files.findOne({ _id: id, ...owner });
        if (!doc) throw new HttpError(404, "File not found.");
        return json({ file: publicFile(doc, true) });
      }
      const list = await files.find(owner, { projection: { content: 0 } }).sort({ updatedAt: -1 }).limit(MAX_FILES).toArray();
      return json({ files: list.map((doc) => publicFile(doc)) });
    }

    if (req.method === "POST") {
      if ((await files.countDocuments(owner)) >= MAX_FILES) {
        throw new HttpError(400, `You can keep up to ${MAX_FILES} files. Delete one to make room.`);
      }
      const input = parseFileInput(body);
      const now = new Date();
      const doc = { _id: randomUUID(), ...owner, ...input, size: input.content.length, createdAt: now, updatedAt: now };
      await files.insertOne(doc);
      return json({ file: publicFile(doc) }, 201);
    }

    if (!id) throw new HttpError(400, "Choose a file first.");

    if (req.method === "PATCH") {
      const set = parseFileInput(body, { partial: true });
      if (!Object.keys(set).length) throw new HttpError(400, "Nothing to save.");
      if (typeof set.content === "string") set.size = set.content.length;
      set.updatedAt = new Date();
      const result = await files.updateOne({ _id: id, ...owner }, { $set: set });
      if (!result.matchedCount) throw new HttpError(404, "File not found.");
      return json({ file: { id, updatedAt: set.updatedAt, ...(set.name ? { name: set.name } : {}) } });
    }

    if (req.method === "DELETE") {
      await files.deleteOne({ _id: id, ...owner });
      return json({ ok: true });
    }

    throw new HttpError(405, "Method not allowed.");
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("Workspace request failed.", error?.name);
    return json({ error: "Your files are temporarily unavailable." }, 500);
  }
}
export default withCors(handler);
