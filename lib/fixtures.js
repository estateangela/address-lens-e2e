import { test as base, expect } from "@playwright/test";

// A page fixture that watches for JavaScript errors and failed API calls. When a UI test fails, it
// attaches what it saw as a "page-health" annotation; the triage reporter uses it to tell a page
// that broke (product) from a selector that went stale on a page that was fine (automation).
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const health = { jsErrors: [], apiFailures: [], cspViolations: [] };
    page.on("pageerror", (err) => health.jsErrors.push(String(err.message || err)));
    page.on("console", (msg) => {
      if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) {
        health.cspViolations.push(msg.text());
      }
    });
    page.on("response", (res) => {
      if (res.url().includes("/api/") && res.status() >= 500) {
        health.apiFailures.push(`${res.request().method()} ${new URL(res.url()).pathname} -> ${res.status()}`);
      }
    });
    page.health = health;
    await use(page);
    if (testInfo.status !== testInfo.expectedStatus) {
      testInfo.annotations.push({ type: "page-health", description: JSON.stringify(health) });
    }
  },
});

export { expect };
