import assert from "node:assert/strict";
import { test } from "node:test";
import { classify } from "../../lib/triage.js";

const healthy = { healthy: true };
const quietPage = { jsErrors: [], apiFailures: [] };

// Real error messages, as Playwright prints them, with the verdict each should get.
const cases = [
  {
    name: "target down before the run",
    failure: { message: "expect(received).toBe(expected)\n\nExpected: 200\nReceived: 400", probe: { healthy: false } },
    want: ["environment", "target-down"],
  },
  {
    name: "connection refused",
    failure: { message: "apiRequestContext.post: connect ECONNREFUSED 127.0.0.1:8080", probe: healthy },
    want: ["environment", "network"],
  },
  {
    name: "browser could not reach the page",
    failure: { message: "page.goto: net::ERR_CONNECTION_RESET at http://localhost:8080/", probe: healthy },
    want: ["environment", "network"],
  },
  {
    name: "Render restarting",
    failure: { message: "expect(received).toBe(expected) // Object.is equality\n\nExpected: 200\nReceived: 502", probe: healthy },
    want: ["environment", "target-unavailable"],
  },
  {
    name: "rate limited, with terminal colours",
    failure: { message: "Expected: \x1b[32m200\x1b[39m\nReceived: \x1b[31m429\x1b[39m", probe: healthy },
    want: ["environment", "target-unavailable"],
  },
  {
    name: "wrong status from a working target",
    failure: { message: "expect(received).toBe(expected)\n\nExpected: 400\nReceived: 200", probe: healthy },
    want: ["product", "assertion"],
  },
  {
    name: "bug in the test",
    failure: { message: "TypeError: Cannot read properties of undefined (reading 'status')", probe: healthy },
    want: ["automation", "test-code-error"],
  },
  {
    name: "selector matches two elements",
    failure: { message: "locator.click: Error: strict mode violation: getByRole('button') resolved to 5 elements", probe: healthy, pageHealth: quietPage },
    want: ["automation", "ambiguous-selector"],
  },
  {
    name: "element missing on a healthy page",
    failure: {
      message: "Error: Timed out 10000ms waiting for expect(locator).toBeVisible()\nLocator: locator('.chain-pill')\nExpected: visible\nReceived: <element(s) not found>",
      probe: healthy,
      pageHealth: quietPage,
    },
    want: ["automation", "stale-selector"],
  },
  {
    name: "element missing because the page threw",
    failure: {
      message: "Error: Timed out 10000ms waiting for expect(locator).toBeVisible()\nReceived: <element(s) not found>",
      probe: healthy,
      pageHealth: { jsErrors: ["TypeError: resp.results is undefined"], apiFailures: [] },
    },
    want: ["product", "page-broke"],
  },
  {
    name: "element missing because the API failed",
    failure: {
      message: "Received: <element(s) not found>",
      probe: healthy,
      pageHealth: { jsErrors: [], apiFailures: ["POST /api/lookup -> 500"] },
    },
    want: ["product", "page-broke"],
  },
  {
    name: "test timeout",
    failure: { message: "Test timeout of 60000ms exceeded.", probe: healthy },
    want: ["review", "timeout"],
  },
  {
    name: "timed out while waiting out the rate limit",
    failure: { message: "Test timeout of 60000ms exceeded.", probe: healthy, rateLimited: true },
    want: ["environment", "rate-limited"],
  },
  {
    name: "a known defect stopped reproducing",
    failure: { message: "Expected: this known defect to reproduce", probe: healthy, fixedKnownIssue: true },
    want: ["review", "known-issue-fixed"],
  },
  {
    name: "nothing recognisable",
    failure: { message: "something odd", probe: healthy },
    want: ["review", "no-rule"],
  },
];

for (const c of cases) {
  test(c.name, () => {
    const got = classify(c.failure);
    assert.deepEqual([got.category, got.rule], c.want);
  });
}

test("a missing message does not throw", () => {
  assert.equal(classify({}).category, "review");
});
