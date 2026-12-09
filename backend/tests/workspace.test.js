import assert from "node:assert/strict";
import test from "node:test";
import { MAX_CONTENT, parseFileInput, publicFile } from "../functions/lib/workspace.js";

test("a new workspace file gets safe defaults", () => {
  assert.deepEqual(parseFileInput({}), { name: "untitled", content: "", language: "" });
});

test("names, content and language are cleaned", () => {
  const input = parseFileInput({ name: "  index\n.html ", content: "<p>hi</p>", language: "HTML" });
  assert.deepEqual(input, { name: "index.html", content: "<p>hi</p>", language: "html" });
  assert.equal(parseFileInput({ language: "<script>" }).language, "");
});

test("an update only changes the fields that were sent", () => {
  assert.deepEqual(parseFileInput({ content: "x" }, { partial: true }), { content: "x" });
  assert.deepEqual(parseFileInput({ name: "   " }, { partial: true }), {});
  assert.deepEqual(parseFileInput({}, { partial: true }), {});
});

test("files over the size limit are refused", () => {
  assert.throws(() => parseFileInput({ content: "a".repeat(MAX_CONTENT + 1) }), { status: 400 });
  assert.equal(parseFileInput({ content: "a".repeat(MAX_CONTENT) }).content.length, MAX_CONTENT);
});

test("the list view leaves the content out", () => {
  const doc = { _id: "id1", name: "a", content: "abc", language: "java", updatedAt: 1, createdAt: 1 };
  assert.equal("content" in publicFile(doc), false);
  assert.equal(publicFile(doc, true).content, "abc");
  assert.equal(publicFile(doc).size, 3);
});
