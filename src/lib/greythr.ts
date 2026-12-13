import type { AttendanceAction, AttendanceRunStatus } from "./types.ts";

export interface GreythrRunOptions {
  url: string;
  username: string;
  password: string;
  action: AttendanceAction;
  dryRun?: boolean;
  headless?: boolean;
}

export interface GreythrRunResult {
  status: AttendanceRunStatus;
  message: string;
  screenshot?: Buffer;
}

/**
 * Automates greytHR ESS login and Sign In / Sign Out attendance punch via Playwright.
 * Intentionally fails fast if CAPTCHA, MFA/OTP, or company leave/holiday blocks are detected.
 */
export async function runGreythrAttendance(
  opts: GreythrRunOptions
): Promise<GreythrRunResult> {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    headless: opts.headless ?? true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    timezoneId: "Asia/Kolkata",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  try {
    const parsedUrl = new URL(opts.url);
    const targetUrl =
      parsedUrl.pathname.includes("/uas/portal/auth/login") ||
      parsedUrl.searchParams.has("login_challenge")
        ? parsedUrl.origin
        : opts.url;

    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30000 });

    // Check if login form is visible
    const userInput = page
      .locator(
        'input[name="username"], input#username, input[placeholder*="Employee" i], input[placeholder*="Login ID" i], input[placeholder*="Username" i], input[type="text"]'
      )
      .first();
    const passInput = page
      .locator('input[name="password"], input#password, input[type="password"]')
      .first();

    await userInput.waitFor({ state: "visible", timeout: 20000 });
    await userInput.fill(opts.username);
    await passInput.fill(opts.password);

    // Check for CAPTCHA before submitting
    const captchaCount = await page
      .locator('iframe[src*="captcha" i], [class*="captcha" i], #captcha')
      .count();
    if (captchaCount > 0) {
      const screenshot = await page.screenshot({ fullPage: true });
      return {
        status: "failed",
        message: "CAPTCHA detected on login page — please sign in manually.",
        screenshot,
      };
    }

    const loginBtn = page
      .locator('button[type="submit"], button:has-text("Log in"), button:has-text("Login"), button:has-text("Sign in")')
      .first();
    await loginBtn.click();

    // Wait for portal home/dashboard to load
    await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(2500);

    // Check for login errors or OTP challenges
    const bodyText = (await page.locator("body").innerText().catch(() => "")).toLowerCase();
    if (
      bodyText.includes("invalid username") ||
      bodyText.includes("invalid credentials") ||
      bodyText.includes("incorrect password")
    ) {
      const screenshot = await page.screenshot({ fullPage: true });
      return {
        status: "failed",
        message: "Login failed: invalid greytHR username or password.",
        screenshot,
      };
    }
    if (bodyText.includes("enter otp") || bodyText.includes("verify otp")) {
      const screenshot = await page.screenshot({ fullPage: true });
      return {
        status: "failed",
        message: "OTP verification required — please sign in manually.",
        screenshot,
      };
    }

    // Scope attendance buttons to main content so we never click the header profile Sign Out
    const mainScope = page.locator("main, gt-home, .page-content, body").first();

    // Check for explicit holiday / leave status on the attendance card if shown
    if (/\b(today is a holiday|on leave today)\b/i.test(bodyText)) {
      const screenshot = await page.screenshot({ fullPage: false });
      return {
        status: "skipped",
        message: "greytHR dashboard indicates today is a holiday or approved leave.",
        screenshot,
      };
    }

    const targetLabel = opts.action === "signin" ? "Sign In" : "Sign Out";
    const oppositeLabel = opts.action === "signin" ? "Sign Out" : "Sign In";

    const targetButton = mainScope
      .locator(`button:has-text("${targetLabel}"), gt-button:has-text("${targetLabel}")`)
      .filter({ hasText: new RegExp(`^\\s*${targetLabel}\\s*$`, "i") })
      .first();

    const oppositeButton = mainScope
      .locator(`button:has-text("${oppositeLabel}"), gt-button:has-text("${oppositeLabel}")`)
      .filter({ hasText: new RegExp(`^\\s*${oppositeLabel}\\s*$`, "i") })
      .first();

    // Wait briefly for attendance widget to finish rendering
    await page
      .locator(`button:has-text("${targetLabel}"), button:has-text("${oppositeLabel}")`)
      .first()
      .waitFor({ state: "visible", timeout: 15000 })
      .catch(() => {});

    const targetVisible = await targetButton.isVisible().catch(() => false);
    const oppositeVisible = await oppositeButton.isVisible().catch(() => false);

    if (!targetVisible && oppositeVisible) {
      return {
        status: "already_done",
        message:
          opts.action === "signin"
            ? "Already signed in (Sign Out button is active)."
            : "Already signed out (Sign In button is active).",
      };
    }

    if (!targetVisible) {
      const screenshot = await page.screenshot({ fullPage: true });
      return {
        status: "failed",
        message: `Could not locate the "${targetLabel}" button on the greytHR dashboard.`,
        screenshot,
      };
    }

    if (opts.dryRun) {
      const screenshot = await page.screenshot({ fullPage: false });
      return {
        status: "dry_run",
        message: `Dry run succeeded: logged in and detected "${targetLabel}" button.`,
        screenshot,
      };
    }

    await targetButton.click();
    await page.waitForTimeout(1500);

    // Some greytHR tenants pop up a confirmation / remarks dialog on Sign In or Sign Out
    const modalSubmit = page
      .locator(
        '[role="dialog"] button:has-text("Confirm"), [role="dialog"] button:has-text("Submit"), [role="dialog"] button:has-text("Sign In"), [role="dialog"] button:has-text("Sign Out")'
      )
      .first();
    if (await modalSubmit.isVisible().catch(() => false)) {
      await modalSubmit.click();
      await page.waitForTimeout(1500);
    }

    // Confirm button flipped to opposite state
    const flipped = await oppositeButton
      .waitFor({ state: "visible", timeout: 10000 })
      .then(() => true)
      .catch(() => false);

    if (!flipped) {
      const screenshot = await page.screenshot({ fullPage: true });
      return {
        status: "failed",
        message: `Clicked "${targetLabel}", but did not observe state switch to "${oppositeLabel}". Please verify manually.`,
        screenshot,
      };
    }

    return {
      status: "success",
      message: `${targetLabel} completed successfully on greytHR.`,
    };
  } catch (err) {
    const screenshot = await page.screenshot({ fullPage: true }).catch(() => undefined);
    return {
      status: "failed",
      message: `Unexpected error: ${err instanceof Error ? err.message : String(err)}`,
      screenshot,
    };
  } finally {
    await browser.close();
  }
}
