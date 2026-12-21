import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CATEGORIES, classify } from "../lib/triage.js";

// A Playwright reporter that sorts every failed test with lib/triage.js and writes
// results/triage.json and results/triage.md. Jenkins and GitHub Actions show the markdown, so the
// first thing a reader sees is whose problem each failure is.
export default class TriageReporter {
  constructor(options = {}) {
    this.outputDir = options.outputDir || "results";
    this.failures = [];
    this.counts = { passed: 0, failed: 0, skipped: 0, known: 0 };
    this.loadErrors = [];
    this.known = [];
  }

  onTestEnd(test, result) {
    if (result.status === "skipped") this.counts.skipped++;
    else if (result.status === "passed" && test.expectedStatus === "passed") this.counts.passed++;
    // A test marked test.fail() for a known defect, failing as expected.
    if (test.expectedStatus === "failed" && result.status === "failed") {
      this.counts.known++;
      const note = test.annotations.find((a) => a.type === "fail");
      this.known.push({ title: test.titlePath().slice(1).join(" › "), note: note?.description || "" });
      return;
    }
    if (result.status === "passed" && test.expectedStatus === "failed") {
      // A known defect that no longer reproduces: the marker must come off.
      this.counts.failed++;
      this.failures.push({
        title: test.titlePath().slice(1).join(" › "),
        file: path.relative(process.cwd(), test.location.file) + ":" + test.location.line,
        message: "Expected: this known defect to reproduce · Received: the test passed; remove test.fail()",
        fixedKnownIssue: true,
      });
      return;
    }
    if (result.status !== "failed" && result.status !== "timedOut") return;
    if (result.retry < test.retries) return; // only the final attempt counts
    this.counts.failed++;
    const message = result.errors.map((e) => e.message || e.value || "").join("\n");
    const health = test.annotations.find((a) => a.type === "page-health")
      || result.annotations?.find((a) => a.type === "page-health");
    this.failures.push({
      title: test.titlePath().slice(1).join(" › "),
      file: path.relative(process.cwd(), test.location.file) + ":" + test.location.line,
      message: stripAnsi(message).slice(0, 2000),
      pageHealth: health ? JSON.parse(health.description) : undefined,
      rateLimited: test.annotations.some((a) => a.type === "rate-limited"),
    });
  }

  // Errors outside any test, such as a spec file that doesn't parse. Without this, a suite that
  // loaded nothing would report "0 failed".
  onError(error) {
    this.loadErrors.push(stripAnsi(error.message || String(error)).split("\n")[0]);
  }

  onEnd() {
    const probe = readProbe(this.outputDir);
    const verdicts = this.failures.map((f) => ({ ...f, ...classify({ ...f, probe }) }));
    const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, verdicts.filter((v) => v.category === c)]));
    mkdirSync(this.outputDir, { recursive: true });
    writeFileSync(
      path.join(this.outputDir, "triage.json"),
      JSON.stringify({ target: probe, counts: this.counts, failures: verdicts, known: this.known }, null, 2),
    );
    for (const e of this.loadErrors) {
      this.counts.failed++;
      byCategory.automation.push({ title: "the suite did not load", file: "", rule: "load-error", why: "a test file failed to load, so its tests never ran", message: e });
    }
    writeFileSync(path.join(this.outputDir, "triage.md"), markdown(probe, this.counts, byCategory, this.known));
    const line = CATEGORIES.map((c) => `${c} ${byCategory[c].length}`).join(" · ");
    const known = this.counts.known ? ` · ${this.counts.known} known issue(s)` : "";
    console.log(`\ntriage: ${this.counts.failed} failed → ${line}${known} (results/triage.md)`);
  }

  printsToStdio() {
    return false;
  }
}

function readProbe(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, "probe.json"), "utf8"));
  } catch {
    return undefined;
  }
}

function stripAnsi(s) {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

const HEADINGS = {
  product: "Product defects: the target answered wrongly",
  automation: "Automation issues: the test needs fixing",
  environment: "Environment issues: the target was unreachable or unavailable",
  review: "Needs a person",
};

function markdown(probe, counts, byCategory, known) {
  const lines = [
    "# Test triage",
    "",
    `Target: ${probe?.url ?? "unknown"} · version ${probe?.version ?? "unknown"} · ${probe?.healthy ? "healthy" : "NOT healthy"} at start`,
    "",
    `${counts.passed} passed · ${counts.failed} failed · ${counts.known} known issues · ${counts.skipped} skipped`,
    "",
  ];
  if (known.length) {
    lines.push("## Known issues, still reproducing", "");
    for (const k of known) lines.push(`- **${k.title}**: ${k.note}`);
    lines.push("");
  }
  if (counts.failed === 0) return lines.concat("No new failures.", "").join("\n");
  for (const c of CATEGORIES) {
    const items = byCategory[c];
    if (!items.length) continue;
    lines.push(`## ${HEADINGS[c]} (${items.length})`, "");
    for (const v of items) {
      const msgLines = v.message.split("\n").map((l) => l.trim()).filter(Boolean);
      const detail = [msgLines[0], ...msgLines.filter((l) => /^(Expected|Received|Locator|Error: strict)/.test(l))]
        .filter((l, i, a) => l && a.indexOf(l) === i)
        .slice(0, 4)
        .join(" · ");
      lines.push(`- **${v.title}** (\`${v.file}\`)`, `  - rule \`${v.rule}\`: ${v.why}`, `  - ${detail}`);
      if (v.rateLimited) lines.push("  - this test waited out the target's rate limit");
    }
    lines.push("");
  }
  return lines.join("\n");
}
