import { promises as fs } from "node:fs";
import path from "node:path";
import {
  DEFAULT_TIMEZONE,
  formatPrettyDate,
  formatTimeIST,
  getIsoWeekday,
  getTodayIST,
} from "./date-utils.ts";
import type {
  AttendanceAction,
  AttendanceLog,
  AttendanceState,
  ParsedCommand,
  SkipEntry,
  SkipScope,
  StoredPushSubscription,
} from "./types.ts";

const LOCAL_STATE_PATH = path.join(process.cwd(), "data", "state.json");
const MAX_LOGS = 60;

export function createDefaultState(): AttendanceState {
  return {
    timezone: DEFAULT_TIMEZONE,
    workdays: [1, 2, 3, 4, 5],
    schedule: {
      signinTime: "10:15",
      signoutTime: "19:45",
    },
    skips: [],
    logs: [],
    pushSubscriptions: [],
  };
}

function getGitHubConfig(): {
  token: string;
  repo: string;
  branch: string;
  filePath: string;
} | null {
  const token = process.env.GH_STATE_TOKEN?.trim();
  const repo = process.env.GH_STATE_REPO?.trim();
  if (!token || !repo) return null;
  return {
    token,
    repo,
    branch: process.env.GH_STATE_BRANCH?.trim() || "main",
    filePath: "data/state.json",
  };
}

async function readFromGitHub(): Promise<{ state: AttendanceState; sha: string }> {
  const cfg = getGitHubConfig();
  if (!cfg) throw new Error("GitHub state backend not configured");

  const url = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.filePath}?ref=${encodeURIComponent(cfg.branch)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (res.status === 404) {
    return { state: createDefaultState(), sha: "" };
  }
  if (!res.ok) {
    throw new Error(`GitHub read failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as { content: string; sha: string };
  const decoded = Buffer.from(data.content, "base64").toString("utf-8");
  return {
    state: normalizeState(JSON.parse(decoded) as Partial<AttendanceState>),
    sha: data.sha,
  };
}

async function writeToGitHub(
  state: AttendanceState,
  sha: string,
  commitMessage: string
): Promise<void> {
  const cfg = getGitHubConfig();
  if (!cfg) throw new Error("GitHub state backend not configured");

  const url = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.filePath}`;
  const encoded = Buffer.from(`${JSON.stringify(state, null, 2)}\n`, "utf-8").toString("base64");

  const body: Record<string, string> = {
    message: commitMessage,
    content: encoded,
    branch: cfg.branch,
  };
  if (sha) {
    body.sha = sha;
  }

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`GitHub write failed (${res.status}): ${errText}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
}

export function normalizeState(raw: Partial<AttendanceState>): AttendanceState {
  const defaults = createDefaultState();
  return {
    timezone: raw.timezone || defaults.timezone,
    workdays: Array.isArray(raw.workdays) && raw.workdays.length > 0 ? raw.workdays : defaults.workdays,
    schedule: {
      signinTime: raw.schedule?.signinTime || defaults.schedule.signinTime,
      signoutTime: raw.schedule?.signoutTime || defaults.schedule.signoutTime,
    },
    skips: Array.isArray(raw.skips) ? raw.skips : [],
    logs: Array.isArray(raw.logs) ? raw.logs : [],
    pushSubscriptions: Array.isArray(raw.pushSubscriptions) ? raw.pushSubscriptions : [],
  };
}

export async function loadState(localPath: string = LOCAL_STATE_PATH): Promise<AttendanceState> {
  if (getGitHubConfig()) {
    const { state } = await readFromGitHub();
    return state;
  }
  try {
    const content = await fs.readFile(localPath, "utf-8");
    return normalizeState(JSON.parse(content) as Partial<AttendanceState>);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return createDefaultState();
    }
    throw err;
  }
}

/**
 * Atomically loads, mutates, and persists state (retrying once on GitHub SHA conflict).
 */
export async function updateState(
  mutator: (state: AttendanceState) => AttendanceState | void,
  commitMessage = "chore: update attendance state",
  localPath: string = LOCAL_STATE_PATH
): Promise<AttendanceState> {
  if (getGitHubConfig()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { state, sha } = await readFromGitHub();
      const next = mutator(state) ?? state;
      try {
        await writeToGitHub(next, sha, commitMessage);
        return next;
      } catch (err) {
        const status = (err as Error & { status?: number }).status;
        if (status === 409 && attempt === 0) continue;
        throw err;
      }
    }
  }

  const state = await loadState(localPath);
  const next = mutator(state) ?? state;
  await fs.mkdir(path.dirname(localPath), { recursive: true });
  await fs.writeFile(localPath, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
  return next;
}

export function addSkipsToState(
  state: AttendanceState,
  dates: string[],
  scope: SkipScope,
  reason: string,
  sourceText?: string,
  now: Date = new Date()
): AttendanceState {
  const createdAt = now.toISOString();
  const byDate = new Map<string, SkipEntry>();
  for (const existing of state.skips) {
    byDate.set(existing.date, existing);
  }

  for (const date of dates) {
    const prev = byDate.get(date);
    if (!prev) {
      byDate.set(date, { date, scope, reason, sourceText, createdAt });
    } else {
      const mergedScope: SkipScope =
        prev.scope === scope ? scope : "both";
      byDate.set(date, {
        date,
        scope: mergedScope,
        reason,
        sourceText: sourceText ?? prev.sourceText,
        createdAt,
      });
    }
  }

  // Keep skips sorted chronologically and prune very old (> 90 days ago) entries
  state.skips = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  return state;
}

export function removeSkipsFromState(
  state: AttendanceState,
  dates: string[],
  scope: SkipScope
): AttendanceState {
  const targetSet = new Set(dates);
  const nextSkips: SkipEntry[] = [];

  for (const entry of state.skips) {
    if (!targetSet.has(entry.date)) {
      nextSkips.push(entry);
      continue;
    }
    if (scope === "both" || entry.scope === scope) {
      continue;
    }
    if (entry.scope === "both") {
      // Removing only signin from "both" leaves signout skipped, and vice versa
      const remaining: SkipScope = scope === "signin" ? "signout" : "signin";
      nextSkips.push({ ...entry, scope: remaining });
    } else {
      nextSkips.push(entry);
    }
  }

  state.skips = nextSkips;
  return state;
}

export function appendLogToState(
  state: AttendanceState,
  log: AttendanceLog
): AttendanceState {
  state.logs = [log, ...state.logs].slice(0, MAX_LOGS);
  return state;
}

/**
 * Determines whether a scheduled attendance action should be skipped for a given date.
 */
export function checkSkipForDate(
  state: AttendanceState,
  dateStr: string,
  action: AttendanceAction
): { skip: boolean; reason?: string } {
  const weekday = getIsoWeekday(dateStr);
  if (!state.workdays.includes(weekday)) {
    return { skip: true, reason: "non-working day (weekend)" };
  }

  const entry = state.skips.find((s) => s.date === dateStr);
  if (entry && (entry.scope === "both" || entry.scope === action)) {
    return { skip: true, reason: entry.reason };
  }

  return { skip: false };
}

export function formatStatusSummary(
  state: AttendanceState,
  now: Date = new Date()
): string {
  const todayStr = getTodayIST(now);
  const upcomingSkips = state.skips.filter((s) => s.date >= todayStr);
  const recentLogs = state.logs.slice(0, 5);

  const lines: string[] = [
    `Attendance Status (${formatPrettyDate(todayStr)})`,
    `Schedule: Sign In ${state.schedule.signinTime} IST • Sign Out ${state.schedule.signoutTime} IST`,
    "",
  ];

  if (upcomingSkips.length === 0) {
    lines.push("Upcoming Skips: None");
  } else {
    lines.push("Upcoming Skips:");
    for (const s of upcomingSkips.slice(0, 10)) {
      const scopeTxt =
        s.scope === "both" ? "All day" : s.scope === "signin" ? "Sign In only" : "Sign Out only";
      lines.push(`• ${formatPrettyDate(s.date)} — ${scopeTxt} (${s.reason})`);
    }
  }

  lines.push("");
  if (recentLogs.length === 0) {
    lines.push("Recent Activity: No runs yet.");
  } else {
    lines.push("Recent Activity:");
    for (const l of recentLogs) {
      const icon =
        l.status === "success" || l.status === "already_done"
          ? "✅"
          : l.status === "skipped"
          ? "⏭️"
          : l.status === "dry_run"
          ? "🧪"
          : "❌";
      lines.push(
        `${icon} ${l.date} ${formatTimeIST(l.timestamp)} [${l.action}] — ${l.message}`
      );
    }
  }

  return lines.join("\n");
}

export async function applyParsedCommand(
  parsed: ParsedCommand,
  rawText: string,
  localPath?: string
): Promise<{ state: AttendanceState; reply: string }> {
  if (parsed.intent === "add_skip") {
    const state = await updateState(
      (s) => addSkipsToState(s, parsed.dates, parsed.scope, parsed.reason, rawText),
      `skip: ${parsed.dates.join(", ")} (${parsed.reason})`,
      localPath
    );
    return { state, reply: parsed.reply };
  }

  if (parsed.intent === "remove_skip") {
    const state = await updateState(
      (s) => removeSkipsFromState(s, parsed.dates, parsed.scope),
      `resume: ${parsed.dates.join(", ")}`,
      localPath
    );
    return { state, reply: parsed.reply };
  }

  const state = await loadState(localPath);
  if (parsed.intent === "status") {
    return { state, reply: formatStatusSummary(state) };
  }

  return { state, reply: parsed.reply };
}

export function upsertPushSubscription(
  state: AttendanceState,
  sub: StoredPushSubscription
): AttendanceState {
  const others = state.pushSubscriptions.filter((s) => s.endpoint !== sub.endpoint);
  state.pushSubscriptions = [sub, ...others].slice(0, 10);
  return state;
}

export function removePushSubscriptionsByEndpoint(
  state: AttendanceState,
  endpoints: string[]
): AttendanceState {
  const removeSet = new Set(endpoints);
  state.pushSubscriptions = state.pushSubscriptions.filter(
    (s) => !removeSet.has(s.endpoint)
  );
  return state;
}

export function hasCompletedActionForDate(
  state: AttendanceState,
  dateStr: string,
  action: AttendanceAction
): boolean {
  return state.logs.some(
    (l) =>
      l.date === dateStr &&
      l.action === action &&
      !l.dryRun &&
      (l.status === "success" || l.status === "already_done" || l.status === "skipped")
  );
}
