import { expect, test } from "@playwright/test";

test.describe("service endpoints", () => {
  test("healthz answers ok", async ({ request }) => {
    const res = await request.get("/healthz");
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe("ok\n");
  });

  test("version names the deployed commit", async ({ request }) => {
    const res = await request.get("/version");
    expect(res.status()).toBe(200);
    const { version } = await res.json();
    expect(typeof version).toBe("string");
    expect(version.length).toBeGreaterThan(0);
  });

  for (const path of ["/", "/api/lookup", "/healthz"]) {
    test(`security headers on ${path}`, async ({ request }) => {
      const res = path === "/api/lookup"
        ? await request.post(path, { data: { address: "" }, failOnStatusCode: false })
        : await request.get(path);
      const h = res.headers();
      expect(h["content-security-policy"]).toContain("default-src 'none'");
      expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["referrer-policy"]).toBe("no-referrer");
    });
  }

  test("lookup answers are never cached by the browser", async ({ request }) => {
    const res = await request.post("/api/lookup", { data: { address: "" }, failOnStatusCode: false });
    expect(res.headers()["cache-control"]).toBe("no-store");
  });

  test("lookup answers other methods with 405", async ({ request }) => {
    // Known defect, found by this test: GET /api/lookup falls through to the static file handler
    // ("GET /") and returns 404. test.fail() keeps it visible: when it is fixed, this test
    // "unexpectedly passes" and the marker has to come off.
    test.fail(true, "known: GET /api/lookup returns 404, not 405");
    const res = await request.get("/api/lookup", { failOnStatusCode: false });
    expect(res.status()).toBe(405);
  });
});
