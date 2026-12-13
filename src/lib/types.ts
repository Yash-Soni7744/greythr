export type AttendanceAction = "signin" | "signout";

export type SkipScope = "both" | AttendanceAction;

export interface SkipEntry {
  /** ISO calendar date in IST (YYYY-MM-DD) */
  date: string;
  /** Whether to skip sign-in, sign-out, or both */
  scope: SkipScope;
  /** Human-readable reason, e.g. "leave", "holiday", "vacation" */
  reason: string;
  /** Original user message if created from natural language */
  sourceText?: string;
  createdAt: string;
}

export type AttendanceRunStatus =
  | "success"
  | "already_done"
  | "skipped"
  | "dry_run"
  | "failed";

export interface AttendanceLog {
  id: string;
  date: string;
  timestamp: string;
  action: AttendanceAction;
  status: AttendanceRunStatus;
  message: string;
  dryRun?: boolean;
}

export interface StoredPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
}

export interface AttendanceState {
  timezone: string;
  /** ISO day of week: 1 = Monday ... 7 = Sunday */
  workdays: number[];
  schedule: {
    signinTime: string;
    signoutTime: string;
  };
  skips: SkipEntry[];
  logs: AttendanceLog[];
  pushSubscriptions: StoredPushSubscription[];
}

export type ParsedCommand =
  | {
      intent: "add_skip";
      dates: string[];
      scope: SkipScope;
      reason: string;
      reply: string;
    }
  | {
      intent: "remove_skip";
      dates: string[];
      scope: SkipScope;
      reply: string;
    }
  | {
      intent: "status";
      reply: string;
    }
  | {
      intent: "help";
      reply: string;
    }
  | {
      intent: "unknown";
      reply: string;
    };
