import {
  addDays,
  expandDateRange,
  formatPrettyDate,
  getIsoWeekday,
  getTodayIST,
  toIsoDate,
} from "./date-utils.ts";
import type { ParsedCommand, SkipScope } from "./types.ts";

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const WEEKDAY_MAP: Record<string, number> = {
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
  sunday: 7,
  sun: 7,
};

function detectScope(text: string): SkipScope {
  const lower = text.toLowerCase();
  const hasSignIn = /\b(sign[\s-]?in|check[\s-]?in|morning|punch[\s-]?in)\b/.test(lower);
  const hasSignOut = /\b(sign[\s-]?out|check[\s-]?out|evening|punch[\s-]?out)\b/.test(lower);

  if (hasSignIn && !hasSignOut) return "signin";
  if (hasSignOut && !hasSignIn) return "signout";
  return "both";
}

function detectReason(text: string): string {
  const lower = text.toLowerCase();
  if (/\bholiday|festival|diwali|holi|christmas|eid|pongal|republic|independence\b/.test(lower)) {
    return "holiday";
  }
  if (/\bsick|unwell|fever|doctor|ill\b/.test(lower)) {
    return "sick leave";
  }
  if (/\bvacation|trip|travel|pto\b/.test(lower)) {
    return "vacation";
  }
  if (/\bhalf[\s-]?day\b/.test(lower)) {
    return "half day";
  }
  if (/\bleave|off\b/.test(lower)) {
    return "leave";
  }
  return "manual skip";
}

function resolveSingleDateToken(token: string, todayStr: string): string | null {
  const lower = token.trim().toLowerCase();
  const baseYear = Number(todayStr.slice(0, 4));

  if (lower === "today" || lower === "aaj") return todayStr;
  if (lower === "tomorrow" || lower === "tmrw" || lower === "tom" || lower === "kal") {
    return addDays(todayStr, 1);
  }
  if (lower === "day after tomorrow" || lower === "parso") {
    return addDays(todayStr, 2);
  }

  // YYYY-MM-DD
  const isoMatch = lower.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return toIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM
  const dmyMatch = lower.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = dmyMatch[3] ? Number(dmyMatch[3]) : baseYear;
    if (year < 100) year += 2000;
    const candidate = toIsoDate(year, month, day);
    if (!candidate) return null;
    // If no year was given and date is > 60 days in the past, assume next year
    if (!dmyMatch[3] && candidate < addDays(todayStr, -60)) {
      return toIsoDate(baseYear + 1, month, day);
    }
    return candidate;
  }

  // "Dec 20", "20 Dec", "December 20, 2026"
  const monthFirst = lower.match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?$/);
  if (monthFirst && MONTH_MAP[monthFirst[1]]) {
    const month = MONTH_MAP[monthFirst[1]];
    const day = Number(monthFirst[2]);
    const year = monthFirst[3] ? Number(monthFirst[3]) : baseYear;
    const candidate = toIsoDate(year, month, day);
    if (!candidate) return null;
    if (!monthFirst[3] && candidate < addDays(todayStr, -60)) {
      return toIsoDate(baseYear + 1, month, day);
    }
    return candidate;
  }

  const dayFirst = lower.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s*,?\s*(\d{4}))?$/);
  if (dayFirst && MONTH_MAP[dayFirst[2]]) {
    const day = Number(dayFirst[1]);
    const month = MONTH_MAP[dayFirst[2]];
    const year = dayFirst[3] ? Number(dayFirst[3]) : baseYear;
    const candidate = toIsoDate(year, month, day);
    if (!candidate) return null;
    if (!dayFirst[3] && candidate < addDays(todayStr, -60)) {
      return toIsoDate(baseYear + 1, month, day);
    }
    return candidate;
  }

  return null;
}

function extractDatesFromText(text: string, todayStr: string): string[] {
  const lower = text.toLowerCase();
  const dates = new Set<string>();

  // 1. Check explicit ranges first:
  //    e.g. "from Dec 20 to Dec 23", "2026-12-20 to 2026-12-22", "20 Dec - 23 Dec", "today to friday"
  const dateAtom =
    "(?:day\\s+after\\s+tomorrow|today|tomorrow|tmrw|tom|\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?|(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s*,?\\s*\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)(?:\\s*,?\\s*\\d{4})?)";

  const rangeRegex = new RegExp(
    `(?:from\\s+)?(${dateAtom})\\s*(?:to|till|until|through|\\-)\\s*(${dateAtom})`,
    "gi"
  );

  for (const match of lower.matchAll(rangeRegex)) {
    const start = resolveSingleDateToken(match[1], todayStr);
    const end = resolveSingleDateToken(match[2], todayStr);
    if (start && end && start <= end) {
      for (const d of expandDateRange(start, end)) {
        dates.add(d);
      }
    }
  }

  // Shorthand month range: "Dec 20 to 23" or "Dec 20-23"
  const sameMonthRangeRegex =
    /\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:to|till|until|-)\s*(\d{1,2})(?:st|nd|rd|th)?\b/gi;
  for (const match of lower.matchAll(sameMonthRangeRegex)) {
    const month = MONTH_MAP[match[1]];
    const startDay = Number(match[2]);
    const endDay = Number(match[3]);
    const year = Number(todayStr.slice(0, 4));
    const start = toIsoDate(year, month, startDay);
    const end = toIsoDate(year, month, endDay);
    if (start && end && start <= end) {
      for (const d of expandDateRange(start, end)) {
        dates.add(d);
      }
    }
  }

  // 2. Single date tokens (if not already covered or additional dates)
  const singleRegex = new RegExp(`\\b(${dateAtom})\\b`, "gi");
  for (const match of lower.matchAll(singleRegex)) {
    const resolved = resolveSingleDateToken(match[1], todayStr);
    if (resolved) {
      dates.add(resolved);
    }
  }

  // 3. Weekday mentions like "on Friday", "next Monday", "this Wednesday"
  const weekdayRegex = /\b(next\s+|this\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b/gi;
  const todayWeekday = getIsoWeekday(todayStr);

  for (const match of lower.matchAll(weekdayRegex)) {
    const modifier = (match[1] ?? "").trim();
    const targetWeekday = WEEKDAY_MAP[match[2]];
    if (!targetWeekday) continue;

    let diff = (targetWeekday - todayWeekday + 7) % 7;
    if (diff === 0 && modifier === "next") {
      diff = 7;
    } else if (modifier === "next" && diff < 7) {
      // "next Monday" when today is Wednesday usually means the upcoming Monday (5 days)
      // or if today is Monday it means +7.
    }
    dates.add(addDays(todayStr, diff));
  }

  return Array.from(dates).sort();
}

function formatScopeLabel(scope: SkipScope): string {
  if (scope === "signin") return "Sign In only";
  if (scope === "signout") return "Sign Out only";
  return "Sign In & Sign Out";
}

export function formatDatesSummary(dates: string[]): string {
  if (dates.length === 0) return "";
  if (dates.length === 1) return formatPrettyDate(dates[0]);
  if (dates.length <= 3) return dates.map(formatPrettyDate).join(", ");
  return `${formatPrettyDate(dates[0])} to ${formatPrettyDate(dates[dates.length - 1])} (${dates.length} days)`;
}

/**
 * Deterministic, zero-API-key plain-English parser for leave/holiday/skip commands.
 * Supports English + common casual phrasing (e.g. "today don't mark attendance for leave").
 */
export function parseNaturalCommand(
  rawText: string,
  now: Date = new Date()
): ParsedCommand {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const todayStr = getTodayIST(now);

  if (!text) {
    return {
      intent: "help",
      reply: getHelpMessage(),
    };
  }

  // Help / start
  if (/^(\/start|\/help|help|commands|\?)$/i.test(text)) {
    return {
      intent: "help",
      reply: getHelpMessage(),
    };
  }

  // Status check
  if (
    /^(\/status|status|list|skips|logs|check|show)$/i.test(text) ||
    /\b(show|check|what(?:'s| is)|list)\b.*\b(status|skips?|leaves?|holidays?|attendance|logs?)\b/.test(
      lower
    )
  ) {
    return {
      intent: "status",
      reply: "Fetching current status...",
    };
  }

  // Quick slash shortcuts
  if (/^\/skip_today$/i.test(text)) {
    return {
      intent: "add_skip",
      dates: [todayStr],
      scope: "both",
      reason: "manual skip",
      reply: `Got it! Skipping Sign In & Sign Out for ${formatPrettyDate(todayStr)}.`,
    };
  }
  if (/^\/skip_tomorrow$/i.test(text)) {
    const tmrw = addDays(todayStr, 1);
    return {
      intent: "add_skip",
      dates: [tmrw],
      scope: "both",
      reason: "manual skip",
      reply: `Got it! Skipping Sign In & Sign Out for ${formatPrettyDate(tmrw)}.`,
    };
  }

  // Detect cancel / resume / undo intent vs skip / leave / holiday intent
  const isRemoveIntent =
    /\b(cancel|undo|remove|delete|resume|clear|enable|re-enable|working)\b/.test(lower) ||
    (/\bmark\b/.test(lower) && !/\b(don't|do not|dont|not|no|skip|avoid|stop)\b/.test(lower));

  const isSkipIntent =
    /\b(skip|leave|holiday|off|vacation|sick|pto|absent|don't|do not|dont|no\s+sign|avoid|stop|wfh\s+off)\b/.test(
      lower
    );

  const scope = detectScope(text);
  let dates = extractDatesFromText(text, todayStr);

  if (isRemoveIntent) {
    if (dates.length === 0) {
      dates = [todayStr];
    }
    return {
      intent: "remove_skip",
      dates,
      scope,
      reply: `Resumed attendance (${formatScopeLabel(scope)}) for ${formatDatesSummary(dates)}.`,
    };
  }

  if (isSkipIntent) {
    if (dates.length === 0) {
      return {
        intent: "unknown",
        reply:
          "I understood you want to skip attendance, but I couldn't tell which date. Try saying e.g. \"skip today\", \"on leave tomorrow\", or \"holiday from Dec 24 to Dec 26\".",
      };
    }

    const reason = detectReason(text);
    return {
      intent: "add_skip",
      dates,
      scope,
      reason,
      reply: `Got it! Skipping ${formatScopeLabel(scope)} on ${formatDatesSummary(dates)} (${reason}).`,
    };
  }

  // If user just typed a bare date like "tomorrow" or "Dec 25" with no other intent, ask politely
  return {
    intent: "unknown",
    reply:
      "I didn't quite catch that. Try messages like:\n• \"Today don't mark attendance, I'm on leave\"\n• \"Holiday tomorrow\"\n• \"Skip Dec 24 to Dec 26\"\n• \"Don't sign out today\"\n• \"Cancel skip today\"\n• \"Status\"",
  };
}

/**
 * Optional Gemini enhancement when deterministic parsing returns "unknown"
 * and GEMINI_API_KEY is configured. Safe fallback — never required.
 */
export async function parseCommandWithOptionalAI(
  rawText: string,
  now: Date = new Date()
): Promise<ParsedCommand> {
  const deterministic = parseNaturalCommand(rawText, now);
  if (deterministic.intent !== "unknown") {
    return deterministic;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return deterministic;
  }

  try {
    const todayStr = getTodayIST(now);
    const prompt = [
      `Today's date in Asia/Kolkata is ${todayStr}.`,
      `Convert the user's message about skipping/resuming office attendance into JSON ONLY with fields:`,
      `{"intent":"add_skip"|"remove_skip"|"status"|"unknown","dates":["YYYY-MM-DD"],"scope":"both"|"signin"|"signout","reason":"short reason"}`,
      `User message: ${JSON.stringify(rawText)}`,
    ].join("\n");

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );

    if (!res.ok) return deterministic;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return deterministic;

    const parsed = JSON.parse(text) as {
      intent?: string;
      dates?: string[];
      scope?: SkipScope;
      reason?: string;
    };

    const validDates = (parsed.dates ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    const scope: SkipScope =
      parsed.scope === "signin" || parsed.scope === "signout" ? parsed.scope : "both";

    if (parsed.intent === "status") {
      return { intent: "status", reply: "Fetching current status..." };
    }
    if (parsed.intent === "add_skip" && validDates.length > 0) {
      const reason = parsed.reason || "leave";
      return {
        intent: "add_skip",
        dates: validDates,
        scope,
        reason,
        reply: `Got it! Skipping ${formatScopeLabel(scope)} on ${formatDatesSummary(validDates)} (${reason}).`,
      };
    }
    if (parsed.intent === "remove_skip" && validDates.length > 0) {
      return {
        intent: "remove_skip",
        dates: validDates,
        scope,
        reply: `Resumed attendance (${formatScopeLabel(scope)}) for ${formatDatesSummary(validDates)}.`,
      };
    }
  } catch {
    // Fall back gracefully to deterministic reply
  }

  return deterministic;
}

export function getHelpMessage(): string {
  return [
    "greytHR Attendance Controller",
    "",
    "Send plain English messages like:",
    "• \"I'm on leave today\"",
    "• \"Holiday tomorrow\"",
    "• \"Skip Dec 24 to Dec 26\"",
    "• \"Don't sign out today\"",
    "• \"Leave on Friday\"",
    "• \"Cancel skip today\"",
    "• \"Status\"",
  ].join("\n");
}
