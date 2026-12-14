import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  addSkipsToState,
  applyParsedCommand,
  checkSkipForDate,
  createDefaultState,
  removePushSubscriptionsByEndpoint,
  removeSkipsFromState,
  upsertPushSubscription,
} from "../src/lib/store.ts";

test("checkSkipForDate respects weekends and scoped skips", () => {
  const state = createDefaultState();

  // Dec 13, 2026 is Sunday -> skipped automatically
  assert.deepEqual(checkSkipForDate(state, "2026-12-13", "signin"), {
    skip: true,
    reason: "non-working day (weekend)",
  });

  // Dec 14, 2026 is Monday -> not skipped initially
  assert.deepEqual(checkSkipForDate(state, "2026-12-14", "signin"), {
    skip: false,
  });

  // Add signout-only skip for Monday
  addSkipsToState(state, ["2026-12-14"], "signout", "half day");
  assert.equal(checkSkipForDate(state, "2026-12-14", "signin").skip, false);
  assert.deepEqual(checkSkipForDate(state, "2026-12-14", "signout"), {
    skip: true,
    reason: "half day",
  });

  // Removing signout removes the entry cleanly
  removeSkipsFromState(state, ["2026-12-14"], "signout");
  assert.equal(checkSkipForDate(state, "2026-12-14", "signout").skip, false);
});

test("removing signin from 'both' keeps signout skipped", () => {
  const state = createDefaultState();
  addSkipsToState(state, ["2026-12-15"], "both", "leave");
  removeSkipsFromState(state, ["2026-12-15"], "signin");

  assert.equal(checkSkipForDate(state, "2026-12-15", "signin").skip, false);
  assert.equal(checkSkipForDate(state, "2026-12-15", "signout").skip, true);
});

test("upsertPushSubscription deduplicates by endpoint and removes cleanly", () => {
  const state = createDefaultState();
  upsertPushSubscription(state, {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: "k1", auth: "a1" },
    createdAt: "2026-12-13T00:00:00.000Z",
  });
  upsertPushSubscription(state, {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: "k2", auth: "a2" },
    createdAt: "2026-12-13T01:00:00.000Z",
  });

  assert.equal(state.pushSubscriptions.length, 1);
  assert.equal(state.pushSubscriptions[0].keys.p256dh, "k2");

  removePushSubscriptionsByEndpoint(state, ["https://fcm.googleapis.com/fcm/send/abc"]);
  assert.equal(state.pushSubscriptions.length, 0);
});

test("applyParsedCommand persists skips to local JSON file", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "greythr-test-"));
  const stateFile = path.join(tmpDir, "state.json");

  try {
    await applyParsedCommand(
      {
        intent: "add_skip",
        dates: ["2026-12-14"],
        scope: "both",
        reason: "leave",
        reply: "Skipping Dec 14",
      },
      "I'm on leave tomorrow",
      stateFile
    );

    const raw = JSON.parse(await fs.readFile(stateFile, "utf-8"));
    assert.equal(raw.skips.length, 1);
    assert.equal(raw.skips[0].date, "2026-12-14");
    assert.equal(raw.skips[0].reason, "leave");
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

import { hasCompletedActionForDate } from "../src/lib/store.ts";

test("hasCompletedActionForDate ignores dry_run and failed runs but catches completed runs", () => {
  const state = createDefaultState();
  state.logs = [
    {
      id: "1",
      date: "2026-12-14",
      timestamp: "2026-12-14T04:45:00.000Z",
      action: "signin",
      status: "dry_run",
      message: "Dry run",
      dryRun: true,
    },
    {
      id: "2",
      date: "2026-12-14",
      timestamp: "2026-12-14T04:46:00.000Z",
      action: "signout",
      status: "failed",
      message: "Error",
    },
  ];

  assert.equal(hasCompletedActionForDate(state, "2026-12-14", "signin"), false);
  assert.equal(hasCompletedActionForDate(state, "2026-12-14", "signout"), false);

  state.logs.unshift({
    id: "3",
    date: "2026-12-14",
    timestamp: "2026-12-14T04:47:00.000Z",
    action: "signin",
    status: "success",
    message: "Done",
  });

  assert.equal(hasCompletedActionForDate(state, "2026-12-14", "signin"), true);
  assert.equal(hasCompletedActionForDate(state, "2026-12-14", "signout"), false);
});
