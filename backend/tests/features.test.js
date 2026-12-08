import assert from "node:assert/strict";
import test from "node:test";
import { captureMemory, memoryPrompt } from "../functions/lib/memory.js";
import { generateTitle } from "../functions/lib/title.js";
import { readTextFile } from "../functions/lib/documents.js";
import { persistedSseStream } from "../functions/chat.js";

const capture = async (text, enabled = true) => {
  const saved = [];
  const db = { collection: () => ({ updateOne: async (_, update) => saved.push(update.$push.memories.text) }) };
  await captureMemory(db, "u", { enabled, memories: [] }, text, "id");
  return saved;
};

test("memory captures clear statements only", async () => {
  assert.deepEqual(await capture("I work as a designer."), ["I work as a designer"]);
  assert.deepEqual(await capture("I like this answer"), []);
  assert.deepEqual(await capture("my password is abc"), []);
  assert.deepEqual(await capture("I work as a designer", false), []);
  assert.equal(memoryPrompt({ enabled: false, profile: { skills: "x" }, memories: [] }), "");
});

test("title is cleaned, and empty on failure", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ choices: [{ message: { content: '"Rust Basics."' } }] }));
  assert.equal(await generateTitle("http://x", "k", "nvidia", "m", "hi"), "Rust Basics");
  globalThis.fetch.mock.mockImplementation(async () => new Response("", { status: 500 }));
  assert.equal(await generateTitle("http://x", "k", "nvidia", "m", "hi"), "");
});

test("text files are read, other files are not", async () => {
  const fetcher = async () => new Response("print(1)");
  assert.equal(await readTextFile({ name: "a.py", size: 8, url: "x" }, fetcher), "print(1)");
  assert.equal(await readTextFile({ name: "a.zip", size: 8, url: "x" }, fetcher), "");
});

// Runs a reply that is stopped after the first chunk and returns the messages written.
async function stoppedReply(temporary) {
  const written = [];
  const db = { collection: () => ({ findOne: async () => ({}), insertOne: async (doc) => written.push(doc), updateOne: async () => {} }) };
  let upstreamController;
  const upstream = new ReadableStream({ start(c) {
    upstreamController = c;
    c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n'));
  } });
  const controller = new AbortController();
  controller.signal.addEventListener("abort", () => { try { upstreamController.error(new Error("aborted")); } catch { /* cancelled */ } });
  const reader = persistedSseStream(upstream, {
    req: {}, controller, db, user: { _id: "u" }, conversationId: "c", userMessageId: "m", assistantMessageId: "a",
    provider: "nvidia", modelConfig: { id: "m", name: "M" }, startedAt: Date.now(), temporary,
  }).getReader();
  await reader.read();
  controller.abort();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return written;
}

test("a stopped reply is saved once as partial", async () => {
  const written = await stoppedReply(false);
  assert.equal(written.length, 1);
  assert.equal(written[0].content, "Hel");
  assert.equal(written[0].metadata.partial, true);
});

test("a temporary chat writes nothing", async () => {
  assert.deepEqual(await stoppedReply(true), []);
});
