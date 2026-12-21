import { expect, test } from "@playwright/test";

// Runs last, and only on our own instance: it uses up the rate limit for this IP on purpose.
test("lookups past the per-minute limit get 429 with Retry-After", async ({ request }) => {
  let refused;
  for (let i = 0; i < 200 && !refused; i++) {
    const res = await request.post("/api/lookup", { data: { address: "hello" }, failOnStatusCode: false });
    if (res.status() === 429) refused = res;
    else expect(res.status()).toBe(200);
  }
  expect(refused, "no 429 after 200 lookups").toBeTruthy();
  expect(refused.headers()["retry-after"]).toBe("60");
  expect((await refused.json()).error).toContain("一分鐘");
});
