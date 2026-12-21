import { expect, test } from "../../lib/fixtures.js";
import { ADDR } from "../../lib/target.js";

const STATUS_LABELS = ["有風險紀錄", "沒有紀錄", "不支援這條鏈", "尚未設定", "額度已用完", "查詢失敗"];

test.describe("the page", () => {
  test("loads with four examples and no errors", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Address Lens/);
    await expect(page.getByRole("heading", { name: "這個地址可以信任嗎？" })).toBeVisible();
    await expect(page.locator(".examples button")).toHaveCount(4);
    await expect(page.getByRole("textbox", { name: "錢包地址" })).toBeVisible();
    expect(page.health.jsErrors).toEqual([]);
    expect(page.health.cspViolations).toEqual([]);
  });

  test("a typo is explained, and no provider card appears", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /打錯一個字的地址/ }).click();
    await expect(page.locator(".welcome")).toBeHidden();
    const turn = page.locator(".turn").last();
    await expect(turn.locator(".you")).toHaveText(ADDR.tronTypo);
    await expect(turn.locator(".notice-warn")).toContainText("檢查碼");
    await expect(turn.locator(".card")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "錢包地址" })).toHaveValue("");
  });

  test("typing an address and pressing Enter submits it", async ({ page }) => {
    await page.goto("/");
    const input = page.getByRole("textbox", { name: "錢包地址" });
    await input.fill(ADDR.evmBadChecksum);
    await input.press("Enter");
    await expect(page.locator(".turn .notice-warn")).toContainText("檢查碼");
  });

  test("a blank submission does nothing", async ({ page }) => {
    await page.goto("/");
    let called = false;
    await page.route("**/api/lookup", (route) => {
      called = true;
      return route.abort();
    });
    await page.getByRole("textbox", { name: "錢包地址" }).fill("   ");
    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.locator(".welcome")).toBeVisible();
    await expect(page.locator(".turn")).toHaveCount(0);
    expect(called).toBe(false);
  });

  test("fits a phone screen without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto("/");
    await page.getByRole("button", { name: /打錯一個字的地址/ }).click();
    await expect(page.locator(".turn .notice-warn")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("what the page does when the API misbehaves", () => {
  // These intercept /api/lookup, so they never reach the server: safe on the public site.

  test("a server error is shown, and the send button comes back", async ({ page }) => {
    await page.route("**/api/lookup", (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "伺服器發生錯誤，請稍後再試" }) }),
    );
    await page.goto("/");
    await page.getByRole("textbox", { name: "錢包地址" }).fill(ADDR.sanctionedTron);
    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.locator(".turn .notice-warn")).toHaveText("伺服器發生錯誤，請稍後再試");
    await expect(page.getByRole("button", { name: "查詢" })).toBeEnabled();
  });

  test("an error without a JSON body still says something", async ({ page }) => {
    await page.route("**/api/lookup", (route) => route.fulfill({ status: 502, body: "<html>Bad Gateway</html>" }));
    await page.goto("/");
    await page.getByRole("textbox", { name: "錢包地址" }).fill(ADDR.sanctionedTron);
    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.locator(".turn .notice-warn")).toHaveText("伺服器回應 502");
  });

  test("while a lookup runs, a loading state shows and the button is disabled", async ({ page }) => {
    let release;
    const held = new Promise((r) => (release = r));
    await page.route("**/api/lookup", async (route) => {
      await held;
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "x" }) });
    });
    await page.goto("/");
    await page.getByRole("textbox", { name: "錢包地址" }).fill(ADDR.sanctionedTron);
    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.locator(".loading")).toBeVisible();
    await expect(page.getByRole("button", { name: "查詢" })).toBeDisabled();
    release();
    await expect(page.locator(".loading")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "查詢" })).toBeEnabled();
  });

  test("an unknown status from the API is shown as-is, never as safe", async ({ page }) => {
    await page.route("**/api/lookup", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          address: ADDR.sanctionedTron, trimmed: false, chain: "tron",
          detection: { input: ADDR.sanctionedTron, matches: [{ chain: "tron" }] },
          results: [{ provider: "x", name: "X", checks: "c", status: "safe", summary: "s", checked_at: new Date().toISOString(), cached: false }],
        }),
      }),
    );
    await page.goto("/");
    await page.getByRole("textbox", { name: "錢包地址" }).fill(ADDR.sanctionedTron);
    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.locator(".card .badge")).toHaveText("safe");
    await expect(page.locator(".card")).toHaveClass(/tone-muted/);
  });

  test("text from the API is shown as text, never run as HTML", async ({ page }) => {
    const evil = '<img src=x onerror="window.__xss=1">';
    await page.route("**/api/lookup", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ address: "x", trimmed: false, detection: { matches: [] }, results: [], message: evil }),
      }),
    );
    await page.goto("/");
    await page.getByRole("textbox", { name: "錢包地址" }).fill("x");
    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.locator(".turn .notice-warn")).toHaveText(evil);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });
});

test.describe("a real lookup in the browser", () => {
  test("the sanctioned example shows three rated cards, flagged first @provider", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /OFAC 制裁名單上的 TRON 地址/ }).click();
    const turn = page.locator(".turn").last();
    await expect(turn.locator(".chain-pill")).toHaveText("TRON", { timeout: 30_000 });
    const cards = turn.locator(".card");
    await expect(cards).toHaveCount(3);
    await expect(cards.first().locator(".badge")).toHaveText("有風險紀錄");
    await expect(turn.locator(".consensus")).toBeVisible();
    // Filter on the card's name: GoPlus's card mentions OFAC in its caveat too.
    const ofac = cards.filter({ has: page.locator(".card-name", { hasText: /^OFAC/ }) });
    await expect(ofac.locator(".trust-badge")).toHaveText("官方資料");
    await expect(ofac.getByRole("link")).toHaveAttribute("href", /sanctionssearch\.ofac\.treas\.gov/);
    for (const label of await turn.locator(".card .badge").allTextContents()) {
      expect(STATUS_LABELS).toContain(label);
    }
    await expect(turn).not.toContainText("安全的地址");
  });

  test("a shared link with ?address= looks it up on load @provider", async ({ page }) => {
    await page.goto(`/?address=${ADDR.sanctionedTron}`);
    await expect(page.locator(".turn .chain-pill")).toHaveText("TRON", { timeout: 30_000 });
  });
});
