import { NextResponse } from "next/server";
import { isAuthorizedPasscode } from "@/lib/auth";
import type { AttendanceAction } from "@/lib/types";

function isAuthorizedCron(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = request.headers.get("authorization")?.trim();
    const querySecret = new URL(request.url).searchParams.get("secret")?.trim();
    if (authHeader === `Bearer ${cronSecret}` || querySecret === cronSecret) {
      return true;
    }
  }
  return false;
}

async function dispatchWorkflow(action: AttendanceAction) {
  const token = process.env.GH_STATE_TOKEN?.trim();
  const repo = process.env.GH_STATE_REPO?.trim();
  const branch = process.env.GH_STATE_BRANCH?.trim() || "main";

  if (!token || !repo) {
    return NextResponse.json(
      { error: "GH_STATE_TOKEN or GH_STATE_REPO is not configured" },
      { status: 500 }
    );
  }

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/attendance.yml/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        ref: branch,
        inputs: {
          action,
          dry_run: "false",
        },
      }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    return NextResponse.json(
      { error: `GitHub dispatch failed (${res.status}): ${text}` },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, dispatched: action });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { action } = await context.params;
  if (action !== "signin" && action !== "signout") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  return dispatchWorkflow(action);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  if (!isAuthorizedPasscode(request) && !isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { action } = await context.params;
  if (action !== "signin" && action !== "signout") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  return dispatchWorkflow(action);
}
