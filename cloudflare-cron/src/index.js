async function githubFetch(url, token, options = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "greythr-cron-trigger",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(options.headers || {}),
        },
      });
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
        return res;
      }
      lastError = new Error(`GitHub API HTTP ${res.status}: ${await res.text()}`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  throw lastError;
}

async function hasRecentDispatch(repo, token, minutes = 15) {
  const res = await githubFetch(
    `https://api.github.com/repos/${repo}/actions/workflows/attendance.yml/runs?per_page=3`,
    token
  );
  if (!res.ok) return false;
  const data = await res.json();
  const cutoff = Date.now() - minutes * 60 * 1000;
  return (data.workflow_runs || []).some(
    (run) => new Date(run.created_at).getTime() >= cutoff
  );
}

export default {
  async scheduled(controller, env) {
    const isSignOut =
      controller.cron === "14 14 * * 1-5" || controller.cron === "19 14 * * 1-5";
    const isBackup =
      controller.cron === "49 4 * * 1-5" || controller.cron === "19 14 * * 1-5";
    const action = isSignOut ? "signout" : "signin";
    const repo = env.GH_STATE_REPO || "Yash-Soni7744/greythr";
    const branch = env.GH_STATE_BRANCH || "main";

    if (!env.GH_STATE_TOKEN) {
      throw new Error("GH_STATE_TOKEN secret is missing on Cloudflare Worker");
    }

    if (isBackup && (await hasRecentDispatch(repo, env.GH_STATE_TOKEN, 15))) {
      console.log(`Backup cron skipped: ${action} already triggered in last 15 mins.`);
      return;
    }

    const res = await githubFetch(
      `https://api.github.com/repos/${repo}/actions/workflows/attendance.yml/dispatches`,
      env.GH_STATE_TOKEN,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      throw new Error(`GitHub dispatch failed (${res.status}): ${await res.text()}`);
    }

    console.log(`Dispatched ${action} workflow (${controller.cron}) at ${new Date().toISOString()}`);
  },

  async fetch() {
    return new Response(
      JSON.stringify({ ok: true, worker: "greythr-cron-trigger" }),
      { headers: { "content-type": "application/json" } }
    );
  },
};
