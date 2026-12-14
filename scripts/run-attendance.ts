import { promises as fs } from "node:fs";
import path from "node:path";
import { formatPrettyDate, formatTimeIST, getTodayIST } from "../src/lib/date-utils.ts";
import { runGreythrAttendance } from "../src/lib/greythr.ts";
import { sendWebPushToState } from "../src/lib/push.ts";
import {
  appendLogToState,
  checkSkipForDate,
  hasCompletedActionForDate,
  loadState,
  removePushSubscriptionsByEndpoint,
  updateState,
} from "../src/lib/store.ts";
import type { AttendanceAction, AttendanceLog, AttendanceState } from "../src/lib/types.ts";

function parseArgs(argv: string[]): {
  action: AttendanceAction;
  dryRun: boolean;
  headed: boolean;
} {
  let action: AttendanceAction = "signin";
  let dryRun = false;
  let headed = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--action" && argv[i + 1]) {
      const val = argv[i + 1].toLowerCase();
      if (val === "signin" || val === "signout") action = val;
      i++;
    } else if (arg.startsWith("--action=")) {
      const val = arg.split("=")[1]?.toLowerCase();
      if (val === "signin" || val === "signout") action = val;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--headed") {
      headed = true;
    }
  }

  return { action, dryRun, headed };
}

async function notifyAndPrune(
  state: AttendanceState,
  title: string,
  body: string,
  tag: string
): Promise<void> {
  const summary = await sendWebPushToState(state, { title, body, tag, url: "/" });
  if (summary.expiredEndpoints.length > 0) {
    await updateState(
      (s) => removePushSubscriptionsByEndpoint(s, summary.expiredEndpoints),
      "push: prune expired subscriptions"
    );
  }
}

async function saveScreenshotArtifact(buffer: Buffer, action: AttendanceAction): Promise<void> {
  const dir = path.join(process.cwd(), "artifacts");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${action}-last-run.png`), buffer);
}

async function main() {
  const { action, dryRun, headed } = parseArgs(process.argv.slice(2));
  const now = new Date();
  const todayStr = getTodayIST(now);
  const label = action === "signin" ? "Sign In" : "Sign Out";

  console.log(`[attendance] Running ${label} for ${todayStr} (dryRun=${dryRun})`);

  const state = await loadState();
  if (!dryRun && hasCompletedActionForDate(state, todayStr, action)) {
    console.log(`[attendance] ${label} already completed or skipped for ${todayStr}; skipping duplicate trigger.`);
    return;
  }

  const skipCheck = checkSkipForDate(state, todayStr, action);

  if (skipCheck.skip && !dryRun) {
    const msg = `Skipped ${label} on ${formatPrettyDate(todayStr)} (${skipCheck.reason}).`;
    console.log(`[attendance] ${msg}`);

    const log: AttendanceLog = {
      id: `${todayStr}-${action}-${Date.now()}`,
      date: todayStr,
      timestamp: now.toISOString(),
      action,
      status: "skipped",
      message: msg,
    };
    const nextState = await updateState(
      (s) => appendLogToState(s, log),
      `log: skipped ${action} on ${todayStr}`
    );
    await notifyAndPrune(
      nextState,
      `⏭️ greytHR ${label} Skipped`,
      msg,
      `greythr-${todayStr}-${action}`
    );
    return;
  }

  const url = process.env.GREYTHR_URL?.trim();
  const username = process.env.GREYTHR_USER?.trim();
  const password = process.env.GREYTHR_PASS?.trim();

  if (!url || !username || !password) {
    throw new Error("Missing GREYTHR_URL, GREYTHR_USER, or GREYTHR_PASS environment variables.");
  }

  const result = await runGreythrAttendance({
    url,
    username,
    password,
    action,
    dryRun,
    headless: !headed,
  });

  if (result.screenshot) {
    await saveScreenshotArtifact(result.screenshot, action).catch(() => {});
  }

  const finishedAt = new Date();
  const log: AttendanceLog = {
    id: `${todayStr}-${action}-${finishedAt.getTime()}`,
    date: todayStr,
    timestamp: finishedAt.toISOString(),
    action,
    status: result.status,
    message: result.message,
    dryRun,
  };

  const nextState = await updateState(
    (s) => appendLogToState(s, log),
    `log: ${action} ${result.status} on ${todayStr}`
  );

  const timeStr = formatTimeIST(finishedAt.toISOString());
  const icon =
    result.status === "success" || result.status === "already_done"
      ? "✅"
      : result.status === "skipped"
      ? "⏭️"
      : result.status === "dry_run"
      ? "🧪"
      : "❌";

  await notifyAndPrune(
    nextState,
    `${icon} greytHR ${label} (${timeStr} IST)`,
    result.message,
    `greythr-${todayStr}-${action}`
  );

  console.log(`[attendance] Result: ${result.status} — ${result.message}`);
  if (result.status === "failed") {
    process.exitCode = 1;
  }
}

main().catch(async (err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error("[attendance] Fatal error:", message);
  const state = await loadState().catch(() => null);
  if (state) {
    await notifyAndPrune(
      state,
      "❌ greytHR Automation Error",
      message,
      "greythr-error"
    ).catch(() => {});
  }
  process.exit(1);
});
