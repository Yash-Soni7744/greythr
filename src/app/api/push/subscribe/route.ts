import { NextResponse } from "next/server";
import { isAuthorizedPasscode } from "@/lib/auth";
import {
  removePushSubscriptionsByEndpoint,
  updateState,
  upsertPushSubscription,
} from "@/lib/store";

export async function POST(request: Request) {
  if (!isAuthorizedPasscode(request)) {
    return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      endpoint?: string;
      expirationTime?: number | null;
      keys?: { p256dh?: string; auth?: string };
    };

    if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
      return NextResponse.json(
        { error: "Invalid PushSubscription payload" },
        { status: 400 }
      );
    }

    const state = await updateState(
      (s) =>
        upsertPushSubscription(s, {
          endpoint: body.endpoint!,
          expirationTime: body.expirationTime ?? null,
          keys: {
            p256dh: body.keys!.p256dh!,
            auth: body.keys!.auth!,
          },
          userAgent: request.headers.get("user-agent")?.slice(0, 120) ?? undefined,
          createdAt: new Date().toISOString(),
        }),
      "push: subscribe device"
    );

    return NextResponse.json({
      ok: true,
      subscriptionCount: state.pushSubscriptions.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to subscribe" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!isAuthorizedPasscode(request)) {
    return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { endpoint?: string };
    if (!body.endpoint) {
      return NextResponse.json({ error: "endpoint is required" }, { status: 400 });
    }

    const state = await updateState(
      (s) => removePushSubscriptionsByEndpoint(s, [body.endpoint!]),
      "push: unsubscribe device"
    );

    return NextResponse.json({
      ok: true,
      subscriptionCount: state.pushSubscriptions.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to unsubscribe" },
      { status: 500 }
    );
  }
}
