import assert from "node:assert/strict";
import test from "node:test";
import { parseNaturalCommand } from "../src/lib/nl-parser.ts";

// Fixed reference moment: Sunday, Dec 13, 2026 at 22:30 IST (17:00 UTC)
const REF_NOW = new Date("2026-12-13T17:00:00.000Z");

test("parses casual leave today message", () => {
  const res = parseNaturalCommand(
    "today don't mark my attendance for leave",
    REF_NOW
  );
  assert.equal(res.intent, "add_skip");
  if (res.intent === "add_skip") {
    assert.deepEqual(res.dates, ["2026-12-13"]);
    assert.equal(res.scope, "both");
    assert.equal(res.reason, "leave");
  }
});

test("parses holiday tomorrow", () => {
  const res = parseNaturalCommand("Tomorrow is a holiday", REF_NOW);
  assert.equal(res.intent, "add_skip");
  if (res.intent === "add_skip") {
    assert.deepEqual(res.dates, ["2026-12-14"]);
    assert.equal(res.scope, "both");
    assert.equal(res.reason, "holiday");
  }
});

test("parses date range like Dec 20 to Dec 22", () => {
  const res = parseNaturalCommand("I am on vacation from Dec 20 to Dec 22", REF_NOW);
  assert.equal(res.intent, "add_skip");
  if (res.intent === "add_skip") {
    assert.deepEqual(res.dates, ["2026-12-20", "2026-12-21", "2026-12-22"]);
    assert.equal(res.reason, "vacation");
  }
});

test("parses shorthand same-month range like Dec 24-26", () => {
  const res = parseNaturalCommand("Skip Dec 24-26 for christmas holiday", REF_NOW);
  assert.equal(res.intent, "add_skip");
  if (res.intent === "add_skip") {
    assert.deepEqual(res.dates, ["2026-12-24", "2026-12-25", "2026-12-26"]);
    assert.equal(res.reason, "holiday");
  }
});

test("parses sign-out only skip", () => {
  const res = parseNaturalCommand("Don't sign out today", REF_NOW);
  assert.equal(res.intent, "add_skip");
  if (res.intent === "add_skip") {
    assert.deepEqual(res.dates, ["2026-12-13"]);
    assert.equal(res.scope, "signout");
  }
});

test("parses weekday skip", () => {
  // Dec 13, 2026 is Sunday -> upcoming Friday is Dec 18, 2026
  const res = parseNaturalCommand("Leave on Friday", REF_NOW);
  assert.equal(res.intent, "add_skip");
  if (res.intent === "add_skip") {
    assert.deepEqual(res.dates, ["2026-12-18"]);
  }
});

test("parses cancel / resume command", () => {
  const res = parseNaturalCommand("Cancel skip today", REF_NOW);
  assert.equal(res.intent, "remove_skip");
  if (res.intent === "remove_skip") {
    assert.deepEqual(res.dates, ["2026-12-13"]);
    assert.equal(res.scope, "both");
  }
});

test("parses status request", () => {
  const res = parseNaturalCommand("status", REF_NOW);
  assert.equal(res.intent, "status");
});
