// Measures Address Lens latency from the outside and writes results/latency.json.
//
//   BASE_URL=https://address-lens.onrender.com node scripts/latency.js
//   OWN_INSTANCE=1 node scripts/latency.js            # also measures real (provider) lookups
//   P95_BUDGET_MS=300 node scripts/latency.js          # exit 1 if a cheap endpoint's p95 is over
//
// What is measured:
//   first request    one request after the run starts: on Render's free tier this includes
//                    waking the service, so it is reported apart from the rest
//   healthz, page    cheap endpoints: the floor set by the network and the server
//   invalid lookup   a lookup refused before any provider is asked: the service's own work
//   provider lookup  (own instance only) a real lookup, first uncached, then served from cache
//
// The public site allows 10 lookups a minute per IP, so there only 5 lookups are measured. A 429 is
// waited out, never timed.

import { mkdir, writeFile } from "node:fs/promises";
import { ADDR, BASE_URL, OWN_INSTANCE } from "../lib/target.js";

const N = Number(process.env.SAMPLES || 30);
const BUDGET = process.env.P95_BUDGET_MS ? Number(process.env.P95_BUDGET_MS) : undefined;

async function timed(fn) {
  const start = performance.now();
  const res = await fn();
  const body = await res.text();
  return { ms: performance.now() - start, status: res.status, body };
}

const get = (path) => () => fetch(BASE_URL + path, { signal: AbortSignal.timeout(90_000) });
const post = (data) => () =>
  fetch(BASE_URL + "/api/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(90_000),
  });

// A 429 is the rate limit answering, not the service: timing it would report a refusal's speed as
// the service's. Wait it out and measure again.
async function measured(fn) {
  for (;;) {
    const r = await timed(fn);
    if (r.status !== 429) return r;
    console.log("  rate-limited; waiting 61 s and measuring again");
    await new Promise((res) => setTimeout(res, 61_000));
  }
}

async function sample(name, fn, n) {
  const runs = [];
  for (let i = 0; i < n; i++) runs.push(await measured(fn));
  const bad = runs.filter((r) => r.status >= 500);
  const ms = runs.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => ms[Math.min(ms.length - 1, Math.ceil((p / 100) * ms.length) - 1)];
  return { name, n, p50: pct(50), p95: pct(95), max: ms.at(-1), errors: bad.length, statuses: [...new Set(runs.map((r) => r.status))] };
}

function row(r) {
  const f = (x) => `${x.toFixed(0).padStart(6)} ms`;
  return `${r.name.padEnd(26)} n=${String(r.n).padEnd(3)} p50 ${f(r.p50)}  p95 ${f(r.p95)}  max ${f(r.max)}  status ${r.statuses.join(",")}`;
}

const first = await timed(get("/healthz"));
const rows = [
  await sample("healthz", get("/healthz"), N),
  await sample("page (GET /)", get("/"), N),
  await sample("invalid lookup", post({ address: ADDR.tronTypo }), OWN_INSTANCE ? N : 5),
];

if (OWN_INSTANCE) {
  // A fresh address each run would be uncached, but every one spends provider quota: one
  // uncached lookup, then cached repeats of the same address.
  const uncached = await measured(post({ address: ADDR.evm, network: "polygon" }));
  const wasCached = JSON.parse(uncached.body).results?.some((r) => r.cached);
  rows.push({ name: `provider lookup (${wasCached ? "already cached" : "uncached"})`, n: 1, p50: uncached.ms, p95: uncached.ms, max: uncached.ms, errors: 0, statuses: [uncached.status] });
  rows.push(await sample("provider lookup (cached)", post({ address: ADDR.evm, network: "polygon" }), N));
}

console.log(`latency of ${BASE_URL}${OWN_INSTANCE ? " (own instance)" : ""}`);
console.log(`${"first request".padEnd(26)} ${first.ms.toFixed(0).padStart(10)} ms  (includes waking the service if it was asleep)`);
for (const r of rows) console.log(row(r));

const over = BUDGET === undefined ? [] : rows.filter((r) => ["healthz", "page (GET /)", "invalid lookup"].includes(r.name) && r.p95 > BUDGET);
await mkdir("results", { recursive: true });
await writeFile(
  "results/latency.json",
  JSON.stringify({ target: BASE_URL, measuredAt: new Date().toISOString(), firstRequestMs: first.ms, budgetP95Ms: BUDGET, rows }, null, 2),
);
const failed = rows.filter((r) => r.errors > 0);
if (failed.length) {
  console.error(`server errors during measurement: ${failed.map((r) => `${r.name} ${r.errors}`).join(", ")}`);
  process.exit(1);
}
if (over.length) {
  console.error(`p95 over the ${BUDGET} ms budget: ${over.map((r) => `${r.name} ${r.p95.toFixed(0)} ms`).join(", ")}`);
  process.exit(1);
}
