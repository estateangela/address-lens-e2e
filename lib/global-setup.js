import { mkdir, writeFile } from "node:fs/promises";
import { BASE_URL, OWN_INSTANCE } from "./target.js";

// Probes the target before any test runs and leaves the answer for the triage reporter: when the
// target is down, every failure that follows is an environment problem, not dozens of product bugs.
// Render's free tier sleeps when idle, so the first request may take a while to wake it.
export default async function globalSetup() {
  const probe = { url: BASE_URL, ownInstance: OWN_INSTANCE, healthy: false, attempts: 0 };
  const deadline = Date.now() + 90_000;
  const started = Date.now();
  while (Date.now() < deadline) {
    probe.attempts++;
    try {
      const res = await fetch(`${BASE_URL}/healthz`, { signal: AbortSignal.timeout(30_000) });
      probe.status = res.status;
      if (res.ok) {
        probe.healthy = true;
        break;
      }
    } catch (err) {
      probe.error = err.cause?.code || err.name;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  probe.wakeMs = Date.now() - started;
  try {
    const v = await fetch(`${BASE_URL}/version`).then((r) => r.json());
    probe.version = v.version;
  } catch {
    // reported as unknown
  }
  await mkdir("results", { recursive: true });
  await writeFile("results/probe.json", JSON.stringify(probe, null, 2));
  console.log(
    probe.healthy
      ? `target ${BASE_URL} is up (version ${probe.version || "unknown"}, ${probe.wakeMs} ms to answer)`
      : `target ${BASE_URL} is NOT healthy after ${probe.attempts} attempts: ${probe.error || probe.status}`,
  );
}
