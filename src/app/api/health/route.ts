import { NextResponse } from "next/server";
import { getTodayIST } from "@/lib/date-utils";

export async function GET() {
  return NextResponse.json({
    ok: true,
    todayIST: getTodayIST(),
    githubStateConfigured: Boolean(
      process.env.GH_STATE_TOKEN && process.env.GH_STATE_REPO
    ),
    pushConfigured: Boolean(
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ),
  });
}
