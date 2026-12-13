import { NextResponse } from "next/server";
import { isAuthorizedPasscode } from "@/lib/auth";
import { sendWebPushToState } from "@/lib/push";
import { loadState, removePushSubscriptionsByEndpoint, updateState } from "@/lib/store";

export async function POST(request: Request) {
  if (!isAuthorizedPasscode(request)) {
    return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
  }

  try {
    const state = await loadState();
    if (state.pushSubscriptions.length === 0) {
      return NextResponse.json(
        { error: "No subscribed devices yet. Tap Enable Push Notifications first." },
        { status: 400 }
      );
    }

    const summary = await sendWebPushToState(state, {
      title: "greytHR Attendance",
      body: "Test notification works! You will receive Sign In & Sign Out alerts here.",
      tag: "greythr-test",
    });

    if (summary.expiredEndpoints.length > 0) {
      await updateState(
        (s) => removePushSubscriptionsByEndpoint(s, summary.expiredEndpoints),
        "push: prune expired subscriptions"
      );
    }

    if (summary.sent === 0) {
      return NextResponse.json(
        { error: "Push delivery failed. Verify VAPID keys in environment variables." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, sent: summary.sent });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Test push failed" },
      { status: 500 }
    );
  }
}
