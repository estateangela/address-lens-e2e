import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, OWN_INSTANCE } from "./lib/target.js";

// @provider tests run a real lookup, which spends GoPlus and Chainabuse quota: only on our own
// instance. The rate-limit project exhausts the target's limit, so it runs last and only there.
const notOnPublicSite = OWN_INSTANCE ? undefined : /@provider/;

export default defineConfig({
  testDir: "tests",
  testIgnore: "unit/**",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: 0, // a flaky test should show up in triage, not be retried away
  globalSetup: "./lib/global-setup.js",
  reporter: [
    ["list"],
    ["junit", { outputFile: "results/junit.xml" }],
    ["html", { outputFolder: "results/html", open: "never" }],
    ["./reporters/triage.js", { outputDir: "results" }],
  ],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "api", testDir: "tests/api", grepInvert: notOnPublicSite },
    {
      name: "ui",
      testDir: "tests/ui",
      grepInvert: notOnPublicSite,
      use: { ...devices["Desktop Chrome"], locale: "zh-TW" },
    },
    ...(OWN_INSTANCE
      ? [{ name: "rate-limit", testDir: "tests/rate-limit", dependencies: ["api", "ui"] }]
      : []),
  ],
});
