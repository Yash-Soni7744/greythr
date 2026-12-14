"use client";

import { useCallback, useEffect, useState } from "react";
import type { AttendanceState } from "@/lib/types";

interface ApiStateResponse {
  todayIST: string;
  passcodeRequired: boolean;
  state: AttendanceState;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function HomePage() {
  const [passcode, setPasscode] = useState("");
  const [needsAuth, setNeedsAuth] = useState(false);
  const [todayIST, setTodayIST] = useState("");
  const [state, setState] = useState<AttendanceState | null>(null);
  const [commandText, setCommandText] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState("");

  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";

  const fetchState = useCallback(async (code: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/state", {
        headers: code ? { "x-passcode": code } : {},
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        setLoading(false);
        return;
      }
      const data = (await res.json()) as ApiStateResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not load attendance state");
      }
      setNeedsAuth(false);
      setTodayIST(data.todayIST);
      setState(data.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem("attendance_passcode") || "";
    setPasscode(saved);
    fetchState(saved);

    if ("serviceWorker" in navigator && "PushManager" in window) {
      setPushSupported(true);
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          setPushSubscribed(Boolean(sub));
        })
        .catch(() => {});
    }
  }, [fetchState]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    window.localStorage.setItem("attendance_passcode", passcode);
    await fetchState(passcode);
  }

  async function sendCommand(textToSend: string) {
    const clean = textToSend.trim();
    if (!clean) return;
    setSubmitting(true);
    setError("");
    setReply("");
    try {
      const res = await fetch("/api/command", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(passcode ? { "x-passcode": passcode } : {}),
        },
        body: JSON.stringify({ text: clean }),
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        return;
      }
      const data = (await res.json()) as {
        reply?: string;
        state?: AttendanceState;
        todayIST?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Command failed");
      }
      if (data.reply) setReply(data.reply);
      if (data.state) setState(data.state);
      if (data.todayIST) setTodayIST(data.todayIST);
      setCommandText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send command");
    } finally {
      setSubmitting(false);
    }
  }

  async function removeSkip(date: string) {
    setError("");
    try {
      const res = await fetch(`/api/state?date=${encodeURIComponent(date)}`, {
        method: "DELETE",
        headers: passcode ? { "x-passcode": passcode } : {},
      });
      const data = (await res.json()) as { state?: AttendanceState; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to remove skip");
      if (data.state) setState(data.state);
      setReply(`Resumed attendance for ${date}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove skip");
    }
  }

  async function triggerPunchNow(action: "signin" | "signout") {
    setSubmitting(true);
    setError("");
    setReply("");
    try {
      const res = await fetch(`/api/cron/${action}`, {
        method: "POST",
        headers: passcode ? { "x-passcode": passcode } : {},
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to trigger punch");
      setReply(
        `Triggered ${action === "signin" ? "Sign In" : "Sign Out"} in the cloud — you'll get a push notification in ~1 minute.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to trigger punch");
    } finally {
      setSubmitting(false);
    }
  }

  async function enablePushNotifications() {
    setPushBusy(true);
    setPushStatusMsg("");
    setError("");
    try {
      if (!vapidPublicKey) {
        throw new Error(
          "NEXT_PUBLIC_VAPID_PUBLIC_KEY is not configured in Vercel environment variables."
        );
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error("Notification permission was denied in browser settings.");
      }

      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        }));

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(passcode ? { "x-passcode": passcode } : {}),
        },
        body: JSON.stringify(sub.toJSON()),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to save push subscription");

      setPushSubscribed(true);
      setPushStatusMsg("Push notifications enabled for this phone!");
      await fetchState(passcode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not enable push notifications");
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePushNotifications() {
    setPushBusy(true);
    setPushStatusMsg("");
    setError("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            ...(passcode ? { "x-passcode": passcode } : {}),
          },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setPushSubscribed(false);
      setPushStatusMsg("Push notifications disabled for this device.");
      await fetchState(passcode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disable notifications");
    } finally {
      setPushBusy(false);
    }
  }

  async function sendTestPush() {
    setPushBusy(true);
    setPushStatusMsg("");
    setError("");
    try {
      const res = await fetch("/api/push/test", {
        method: "POST",
        headers: passcode ? { "x-passcode": passcode } : {},
      });
      const data = (await res.json()) as { sent?: number; error?: string };
      if (!res.ok) throw new Error(data.error || "Test push failed");
      setPushStatusMsg(`Test notification sent (${data.sent ?? 1} device).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test push failed");
    } finally {
      setPushBusy(false);
    }
  }

  if (needsAuth) {
    return (
      <main className="container">
        <div className="card" style={{ marginTop: 48 }}>
          <h1 className="title">greytHR Attendance</h1>
          <p className="subtitle">Enter your passcode to manage leave & holidays.</p>
          <form onSubmit={handleUnlock} className="inputRow" style={{ marginTop: 16 }}>
            <input
              type="password"
              inputMode="numeric"
              className="input"
              placeholder="Passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btnPrimary">
              Unlock
            </button>
          </form>
        </div>
      </main>
    );
  }

  const upcomingSkips = (state?.skips ?? []).filter((s) => !todayIST || s.date >= todayIST);
  const recentLogs = (state?.logs ?? []).slice(0, 8);
  const deviceCount = state?.pushSubscriptions?.length ?? 0;

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1 className="title">greytHR Attendance</h1>
          <p className="subtitle">
            Mon–Fri • Sign In {state?.schedule.signinTime ?? "10:15"} • Sign Out{" "}
            {state?.schedule.signoutTime ?? "19:45"} IST
          </p>
        </div>
        <button
          type="button"
          className="btnQuick"
          style={{ padding: "8px 12px" }}
          onClick={() => fetchState(passcode)}
          disabled={loading}
        >
          {loading ? "..." : "Refresh"}
        </button>
      </header>

      <section className="card">
        <h2 className="cardTitle">Tell me in plain English</h2>
        <form
          className="inputRow"
          onSubmit={(e) => {
            e.preventDefault();
            sendCommand(commandText);
          }}
        >
          <textarea
            rows={2}
            className="textarea"
            placeholder="e.g. Today don't mark my attendance, I'm on leave"
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
          />
          <button type="submit" className="btnPrimary" disabled={submitting}>
            {submitting ? "Updating..." : "Save Instruction"}
          </button>
        </form>

        <ul className="examples">
          <li>&ldquo;I&apos;m on leave today&rdquo; or &ldquo;Holiday tomorrow&rdquo;</li>
          <li>&ldquo;Skip Dec 24 to Dec 26&rdquo; or &ldquo;Leave on Friday&rdquo;</li>
          <li>&ldquo;Don&apos;t sign out today&rdquo; or &ldquo;Cancel skip today&rdquo;</li>
        </ul>

        {reply && <div className="replyBox">{reply}</div>}
        {error && <div className="errorBox">{error}</div>}
      </section>

      <section className="card">
        <h2 className="cardTitle">One-Tap Actions</h2>
        <div className="quickGrid">
          <button
            type="button"
            className="btnQuick"
            disabled={submitting}
            onClick={() => sendCommand("I am on leave today")}
          >
            Skip Today (All)
          </button>
          <button
            type="button"
            className="btnQuick"
            disabled={submitting}
            onClick={() => sendCommand("Don't sign out today")}
          >
            Skip Sign Out Today
          </button>
          <button
            type="button"
            className="btnQuick"
            disabled={submitting}
            onClick={() => sendCommand("Holiday tomorrow")}
          >
            Skip Tomorrow
          </button>
          <button
            type="button"
            className="btnQuick"
            disabled={submitting}
            onClick={() => sendCommand("Cancel skip today")}
          >
            Resume Today
          </button>
          <button
            type="button"
            className="btnQuick"
            disabled={submitting}
            onClick={() => triggerPunchNow("signin")}
          >
            Punch Sign In Now
          </button>
          <button
            type="button"
            className="btnQuick"
            disabled={submitting}
            onClick={() => triggerPunchNow("signout")}
          >
            Punch Sign Out Now
          </button>
        </div>
      </section>

      <section className="card">
        <h2 className="cardTitle">Phone Push Notifications</h2>
        {!pushSupported ? (
          <p className="subtitle">
            Push notifications require Android Chrome (HTTPS) or an installed Home Screen PWA.
          </p>
        ) : (
          <div className="inputRow">
            <p className="subtitle" style={{ margin: 0 }}>
              {pushSubscribed
                ? `Enabled on this phone (${deviceCount} subscribed device${deviceCount === 1 ? "" : "s"}).`
                : `Not enabled on this device yet (${deviceCount} subscribed device${deviceCount === 1 ? "" : "s"}).`}
            </p>
            <div className="quickGrid">
              {!pushSubscribed ? (
                <button
                  type="button"
                  className="btnPrimary"
                  style={{ gridColumn: "1 / -1" }}
                  disabled={pushBusy}
                  onClick={enablePushNotifications}
                >
                  {pushBusy ? "Enabling..." : "Enable Push Notifications"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btnQuick"
                    disabled={pushBusy}
                    onClick={sendTestPush}
                  >
                    {pushBusy ? "Sending..." : "Send Test Alert"}
                  </button>
                  <button
                    type="button"
                    className="btnQuick"
                    disabled={pushBusy}
                    onClick={disablePushNotifications}
                  >
                    Disable
                  </button>
                </>
              )}
            </div>
            {pushStatusMsg && <div className="replyBox" style={{ marginTop: 4 }}>{pushStatusMsg}</div>}
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="cardTitle">Upcoming Skips & Holidays</h2>
        {upcomingSkips.length === 0 ? (
          <p className="subtitle">No skipped days scheduled. Cloud bot will run normally.</p>
        ) : (
          <div className="list">
            {upcomingSkips.map((skip) => (
              <div key={skip.date} className="listItem">
                <div>
                  <div className="itemMain">
                    {skip.date} —{" "}
                    {skip.scope === "both"
                      ? "All day"
                      : skip.scope === "signin"
                      ? "Sign In only"
                      : "Sign Out only"}
                  </div>
                  <div className="itemSub">Reason: {skip.reason}</div>
                </div>
                <button
                  type="button"
                  className="btnSmall"
                  onClick={() => removeSkip(skip.date)}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="cardTitle">Recent Cloud Runs</h2>
        {recentLogs.length === 0 ? (
          <p className="subtitle">No runs recorded yet.</p>
        ) : (
          <div className="list">
            {recentLogs.map((log) => {
              const badgeClass =
                log.status === "success" || log.status === "already_done"
                  ? "badge badgeSuccess"
                  : log.status === "skipped" || log.status === "dry_run"
                  ? "badge badgeSkip"
                  : "badge badgeFail";

              return (
                <div key={log.id} className="listItem">
                  <div>
                    <div className="itemMain">
                      {log.date} • {log.action === "signin" ? "Sign In" : "Sign Out"}
                    </div>
                    <div className="itemSub">{log.message}</div>
                  </div>
                  <span className={badgeClass}>{log.status}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
