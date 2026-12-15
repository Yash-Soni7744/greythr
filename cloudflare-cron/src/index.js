export default {
  async scheduled(controller, env, ctx) {
    const action = controller.cron === "14 14 * * 1-5" ? "signout" : "signin";
    const repo = env.GH_STATE_REPO || "Yash-Soni7744/greythr-attendance-automation";
    const branch = env.GH_STATE_BRANCH || "main";

    if (!env.GH_STATE_TOKEN) {
      throw new Error("GH_STATE_TOKEN secret is missing on Cloudflare Worker");
    }

    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/attendance.yml/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.GH_STATE_TOKEN}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "greythr-cron-trigger",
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
      throw new Error(`GitHub dispatch failed (${res.status}): ${text}`);
    }

    console.log(`Dispatched ${action} workflow at ${new Date().toISOString()}`);
  },

  async fetch() {
    return new Response(
      JSON.stringify({ ok: true, worker: "greythr-cron-trigger" }),
      { headers: { "content-type": "application/json" } }
    );
  },
};
