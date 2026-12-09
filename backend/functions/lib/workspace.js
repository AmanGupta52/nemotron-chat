// Validation helpers for the coding workspace files saved in the database.
import { HttpError } from "./security.js";

export const MAX_FILES = 50;
export const MAX_CONTENT = 15_000;
export const MAX_NAME = 80;

// Returns only the fields that were sent, cleaned. Throws a 400 for content that is too large.
export function parseFileInput(body = {}, { partial = false } = {}) {
  const out = {};
  if (typeof body.name === "string") {
    out.name = body.name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_NAME);
    if (!out.name && partial) delete out.name;
  }
  if (typeof body.content === "string") {
    if (body.content.length > MAX_CONTENT) {
      throw new HttpError(400, `This file is too large. The limit is ${MAX_CONTENT.toLocaleString("en-US")} characters.`);
    }
    out.content = body.content;
  }
  if (typeof body.language === "string") {
    out.language = /^[a-z0-9+#.-]{0,20}$/i.test(body.language) ? body.language.toLowerCase() : "";
  }
  if (!partial) {
    out.name ||= "untitled";
    out.content ??= "";
    out.language ??= "";
  }
  return out;
}

export function publicFile(doc, withContent = false) {
  return {
    id: doc._id,
    name: doc.name,
    language: doc.language || "",
    size: doc.size ?? (doc.content || "").length,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(withContent ? { content: doc.content || "" } : {}),
  };
}
