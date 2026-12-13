import type { AttendanceState } from "./types.ts";

export interface PushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}

export interface PushDeliverySummary {
  sent: number;
  failed: number;
  expiredEndpoints: string[];
}

/**
 * Sends a Web Push notification (VAPID) to all saved PWA subscriptions.
 * Returns expired endpoints (HTTP 404/410) so the caller can prune them.
 */
export async function sendWebPushToState(
  state: AttendanceState,
  payload: PushPayload
): Promise<PushDeliverySummary> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.com";

  if (!publicKey || !privateKey) {
    console.log("[push] Skipped Web Push (missing NEXT_PUBLIC_VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY)");
    return { sent: 0, failed: 0, expiredEndpoints: [] };
  }

  if (state.pushSubscriptions.length === 0) {
    console.log("[push] No subscribed devices found in state.json");
    return { sent: 0, failed: 0, expiredEndpoints: [] };
  }

  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(subject, publicKey, privateKey);

  let sent = 0;
  let failed = 0;
  const expiredEndpoints: string[] = [];
  const encodedPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag || "greythr-attendance",
    url: payload.url || "/",
  });

  await Promise.all(
    state.pushSubscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime ?? null,
            keys: sub.keys,
          },
          encodedPayload
        );
        sent++;
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        } else {
          failed++;
          console.error(
            `[push] Failed for endpoint ${sub.endpoint.slice(0, 40)}...:`,
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    })
  );

  return { sent, failed, expiredEndpoints };
}
