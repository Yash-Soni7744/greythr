export const DEFAULT_TIMEZONE = "Asia/Kolkata";

const IST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: DEFAULT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const IST_PRETTY_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: DEFAULT_TIMEZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const IST_TIME_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: DEFAULT_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

/** Returns today's calendar date in Asia/Kolkata as YYYY-MM-DD. */
export function getTodayIST(now: Date = new Date()): string {
  return IST_DATE_FORMATTER.format(now);
}

/** Returns ISO weekday (1 = Mon ... 7 = Sun) for a YYYY-MM-DD string. */
export function getIsoWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/** Adds N calendar days to a YYYY-MM-DD string. */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Expands an inclusive YYYY-MM-DD range (capped to prevent runaway ranges). */
export function expandDateRange(
  startStr: string,
  endStr: string,
  maxDays = 60
): string[] {
  if (startStr > endStr) {
    return [];
  }
  const result: string[] = [];
  let current = startStr;
  while (current <= endStr && result.length < maxDays) {
    result.push(current);
    current = addDays(current, 1);
  }
  return result;
}

/** Formats a YYYY-MM-DD string nicely in IST, e.g. "Mon, 14 Dec 2026". */
export function formatPrettyDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  // Use 12:00 UTC so IST (+05:30) stays on the same calendar date
  const dt = new Date(Date.UTC(y, m - 1, d, 6, 30));
  return IST_PRETTY_FORMATTER.format(dt);
}

/** Formats an ISO timestamp in IST clock time, e.g. "10:15 am". */
export function formatTimeIST(isoTimestamp: string): string {
  return IST_TIME_FORMATTER.format(new Date(isoTimestamp));
}

/** Validates calendar validity of YYYY-MM-DD (rejects e.g. 2026-02-31). */
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function toIsoDate(year: number, month: number, day: number): string | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
