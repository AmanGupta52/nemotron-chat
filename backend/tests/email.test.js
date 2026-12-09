import assert from "node:assert/strict";
import test from "node:test";
import { emailCopy, firstName } from "../functions/lib/email.js";

test("the subject never starts with, or contains, the code", () => {
  for (const purpose of ["verify your email", "reset your password"]) {
    const { subject } = emailCopy(purpose, "Asha Patel");
    assert.doesNotMatch(subject, /\d{4,}/);
    assert.doesNotMatch(subject, /^\W*\d/);
  }
});

test("the email greets the person by first name", () => {
  assert.equal(emailCopy("verify your email", "Asha Patel").greeting, "Hi Asha,");
  assert.equal(emailCopy("reset your password", "").greeting, "Hi there,");
});

test("names are cleaned before they go into the email", () => {
  assert.equal(firstName('  <b>Ravi</b> Kumar '), "bRavi/b");
  assert.equal(firstName("Mira\nSingh"), "Mira");
  assert.equal(firstName(undefined), "");
});

test("reset and verification emails use different wording", () => {
  assert.match(emailCopy("reset your password", "A").subject, /password/i);
  assert.match(emailCopy("verify your email", "A").subject, /email/i);
});
