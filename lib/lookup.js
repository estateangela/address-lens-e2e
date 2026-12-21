import { test } from "@playwright/test";

// The public site allows each IP 10 lookups a minute. A 429 there says nothing about the product,
// so lookup() waits out Retry-After and tries again, and records that it did. The rate-limit test
// itself calls request.post directly.
export async function lookup(request, body, { retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    // A string body is sent as-is, to test malformed JSON.
    const res = await request.post("/api/lookup", {
      data: body,
      headers: { "Content-Type": "application/json" },
      failOnStatusCode: false,
    });
    if (res.status() !== 429 || attempt >= retries) return res;
    const wait = Number(res.headers()["retry-after"] || 60);
    const info = test.info();
    info.annotations.push({ type: "rate-limited", description: `waited ${wait}s for the target's rate limit` });
    info.setTimeout(info.timeout + (wait + 15) * 1000); // the wait is not the test's fault
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}

// Order a page or API must keep: results with something to say come first.
export const RANK = { flagged: 0, no_record: 1, quota_exceeded: 3, error: 3, unsupported: 4, not_configured: 4 };
export function rank(r) {
  if (r.status === "no_record" && r.caveat) return 2;
  return RANK[r.status];
}
