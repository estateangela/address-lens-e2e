import { expect, test } from "@playwright/test";
import { lookup, rank } from "../../lib/lookup.js";
import { ADDR, STATUSES } from "../../lib/target.js";

test.describe("requests the service must refuse", () => {
  const cases = [
    { name: "empty address", body: { address: "" }, error: "請輸入一個地址" },
    { name: "only whitespace", body: { address: "  \n\t " }, error: "請輸入一個地址" },
    { name: "longer than any address", body: { address: "a".repeat(201) }, error: null },
    { name: "unknown EVM network", body: { address: ADDR.evm, network: "doge" }, error: "不支援的 EVM 網路" },
    { name: "an unknown field", body: { address: ADDR.evm, chain: "evm" }, error: "請求格式不對" },
  ];
  for (const c of cases) {
    test(c.name, async ({ request }) => {
      const res = await lookup(request, c.body);
      expect(res.status()).toBe(400);
      const body = await res.json();
      if (c.error) expect(body.error).toBe(c.error);
      else expect(body.error).toBeTruthy();
    });
  }

  test("a body over 4 KB", async ({ request }) => {
    const res = await lookup(request, { address: "T" + "x".repeat(5000) });
    expect(res.status()).toBe(400);
  });

  test("malformed JSON", async ({ request }) => {
    const res = await lookup(request, '{"address": "T');
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe("請求格式不對");
  });
});

test.describe("invalid addresses are explained and never sent to a provider", () => {
  const cases = [
    { name: "TRON address with a typo", address: ADDR.tronTypo, says: ["TRON", "檢查碼", "沒有送出查詢"], likely: "tron" },
    { name: "EVM address with a broken EIP-55 checksum", address: ADDR.evmBadChecksum, says: ["檢查碼"], likely: "evm" },
    { name: "not an address at all", address: "hello", says: [], likely: undefined },
  ];
  for (const c of cases) {
    test(c.name, async ({ request }) => {
      const res = await lookup(request, { address: c.address });
      expect(res.status()).toBe(200);
      const body = await res.json();
      // No provider was asked: an invalid address must never come back with a risk verdict.
      expect(body.results).toEqual([]);
      expect(body.consensus).toBeUndefined();
      expect(body.detection.matches).toEqual([]);
      expect(body.message).toBeTruthy();
      for (const s of c.says) expect(body.message).toContain(s);
      expect(body.detection.likely?.chain).toBe(c.likely);
    });
  }

  test("surrounding whitespace is trimmed and reported", async ({ request }) => {
    const res = await lookup(request, { address: `  ${ADDR.tronTypo}\n` });
    const body = await res.json();
    expect(body.address).toBe(ADDR.tronTypo);
    expect(body.trimmed).toBe(true);
  });
});

test.describe("a real lookup", () => {
  test("a sanctioned TRON address @provider", async ({ request }) => {
    const res = await lookup(request, { address: ADDR.sanctionedTron });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.chain).toBe("tron");
    expect(body.networks).toBeUndefined(); // EVM networks only

    const ids = body.results.map((r) => r.provider).sort();
    expect(ids).toEqual(expect.arrayContaining(["chainabuse", "goplus", "ofac"]));
    for (const r of body.results) expect(STATUSES).toContain(r.status);

    // The OFAC list is the one answer known for certain: this address is on it.
    const ofac = body.results.find((r) => r.provider === "ofac");
    expect(ofac.status).toBe("flagged");
    expect(ofac.trust.level).toBe("official");
    expect(ofac.link).toMatch(/^https:\/\/sanctionssearch\.ofac\.treas\.gov\/Details\.aspx\?id=\d+$/);

    // Results with something to say come first.
    const ranks = body.results.map(rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(body.consensus?.level).toBeTruthy();
  });

  test("an EVM address in lower case hits the same cache entry @provider", async ({ request }) => {
    await lookup(request, { address: ADDR.evm });
    const res = await lookup(request, { address: ADDR.evm.toLowerCase() });
    const body = await res.json();
    expect(body.network).toBe("ethereum");
    const answered = body.results.filter((r) => r.status === "flagged" || r.status === "no_record");
    expect(answered.length).toBeGreaterThan(0);
    for (const r of answered) expect(r.cached).toBe(true);
  });
});
