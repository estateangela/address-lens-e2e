// Sorts a failed test into whose problem it is:
//
//   environment  the target was down, unreachable, restarting or rate-limiting us
//   automation   the test itself is wrong: a bug in test code, or a selector that no longer
//                matches a page that was otherwise working
//   product      the target answered, but not with what it should have
//   review       none of the rules is sure; a person should look
//
// Each verdict names the rule that decided it, so a wrong verdict can be traced and the rule fixed.

const RULES = [
  {
    category: "review",
    rule: "known-issue-fixed",
    why: "a test marked as a known defect passed: confirm the fix and remove test.fail()",
    test: (f) => f.fixedKnownIssue === true,
  },
  {
    category: "environment",
    rule: "target-down",
    why: "the health probe failed before the run, so every failure after it is the environment",
    test: (f) => f.probe && f.probe.healthy === false,
  },
  {
    category: "environment",
    rule: "network",
    why: "the request never got an answer",
    test: (f) => /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket hang up|net::ERR_[A-Z_]+/.test(f.message),
  },
  {
    category: "environment",
    rule: "target-unavailable",
    why: "the target answered 429, 502, 503 or 504: rate limited, restarting or overloaded",
    test: (f) => /Received:\s*(?:\x1b\[\d+m)*(429|502|503|504)\b/.test(f.message),
  },
  {
    category: "environment",
    rule: "rate-limited",
    why: "the test was rate-limited by the target and ran out of time waiting",
    test: (f) => f.rateLimited === true && /Test timeout of \d+ms exceeded/.test(f.message),
  },
  {
    category: "automation",
    rule: "test-code-error",
    why: "the test's own code threw",
    test: (f) => /^(TypeError|ReferenceError|SyntaxError|RangeError)\b/m.test(f.message) || /is not a function|Cannot read propert/.test(f.message),
  },
  {
    category: "automation",
    rule: "ambiguous-selector",
    why: "a selector matched more than one element",
    test: (f) => /strict mode violation/.test(f.message),
  },
  {
    category: "product",
    rule: "page-broke",
    why: "the page threw a JavaScript error or an API call it made failed",
    test: (f) => f.pageHealth && (f.pageHealth.jsErrors.length > 0 || f.pageHealth.apiFailures.length > 0),
  },
  {
    category: "automation",
    rule: "stale-selector",
    why: "an element was never found while the page itself was healthy: the selector likely no longer matches",
    test: (f) => f.pageHealth && /element\(s\) not found|waiting for (getBy|locator)/.test(f.message),
  },
  {
    category: "review",
    rule: "timeout",
    why: "the test ran out of time; slow target or stuck test",
    test: (f) => /Test timeout of \d+ms exceeded/.test(f.message),
  },
  {
    category: "product",
    rule: "assertion",
    why: "the target answered, but not with the expected value",
    test: (f) => /expect\(/.test(f.message) || /Expected:/.test(f.message),
  },
];

/**
 * @param {{message: string, probe?: {healthy: boolean}, pageHealth?: {jsErrors: string[], apiFailures: string[]}}} failure
 * @returns {{category: string, rule: string, why: string}}
 */
export function classify(failure) {
  const f = { ...failure, message: failure.message || "" };
  for (const r of RULES) {
    if (r.test(f)) return { category: r.category, rule: r.rule, why: r.why };
  }
  return { category: "review", rule: "no-rule", why: "no rule matched" };
}

export const CATEGORIES = ["product", "automation", "environment", "review"];
