# address-lens-e2e

[![e2e](https://github.com/estateangela/address-lens-e2e/actions/workflows/e2e.yml/badge.svg)](https://github.com/estateangela/address-lens-e2e/actions/workflows/e2e.yml)

**English** | [中文說明](#中文說明)

UI, API and latency tests for [Address Lens](https://github.com/Jest-Test-Team/address-lens), a
live service that checks a crypto wallet address against three screening sources. Written in
Node.js with Playwright, run by Jenkins (pipeline as code, Jenkins configured as code) and by
GitHub Actions.

Every failed run ends with a **triage**: each failure is sorted into a product defect, an
automation issue or an environment issue, with the rule that decided it.

## What is tested

| Area | Tests | Examples |
|---|---|---|
| API contract | 20 | every refusal (empty, too long, unknown network, unknown field, malformed JSON, body over 4 KB) with its exact message; invalid addresses come back explained and are **never sent to a provider**; security headers; `no-store` caching |
| Real lookups (`@provider`) | 4 | a sanctioned TRON address is flagged by OFAC with an official-source rating and a working OFAC link; results are ordered with answers first; an EVM address in lower case hits the same cache entry |
| UI | 5 | the typo example explains the checksum and shows no provider card; Enter submits; blank input does nothing; fits a 375 px screen; no CSP violations |
| UI against a misbehaving API | 5 | a 500 and a non-JSON 502 are shown to the user; loading state and disabled button while a lookup runs; an unknown status is shown as-is and never as "safe"; API text containing HTML is shown as text, not run |
| Rate limit | 1 | past the per-minute limit: `429` with `Retry-After: 60` |
| Triage rules (unit) | 16 | real Playwright error messages, each with the verdict it must get |

## Two targets, two sets of rules

The public site is someone's real service with real limits: Chainabuse allows about 10 calls a
month, and the site allows 10 lookups a minute per IP. So:

| | Own instance (`OWN_INSTANCE=1`) | Public site |
|---|---|---|
| Where | built from Address Lens's `main` for each run, next to Jenkins or in Actions | https://address-lens.onrender.com |
| `@provider` tests (spend GoPlus/Chainabuse quota) | run | skipped |
| Rate-limit test (exhausts the limit on purpose) | runs last | not included |
| A `429` during a lookup | waited out, test timeout extended by the wait, recorded on the test | same |
| When | every push, every Jenkins build | daily, and on demand |

The UI error-handling tests intercept `/api/lookup` in the browser, so they cost the server nothing
and run everywhere.

## Triage

`reporters/triage.js` reads every failure, applies the rules in `lib/triage.js` and writes
`results/triage.md` (shown in the Jenkins log and the Actions summary) and `results/triage.json`.

| Verdict | Decided by |
|---|---|
| environment | the health probe failed before the run; connection refused or reset; the target answered 429/502/503/504; a rate-limited test ran out of time |
| automation | a test file failed to load; the test's own code threw; a selector matched several elements; an element never appeared **while the page had no JavaScript errors and no failed API calls** |
| product | the page threw or its API call failed; the target answered with the wrong value |
| review | a plain timeout, a known defect that stopped reproducing, or no rule matched |

The page fixture records JavaScript errors, CSP violations and failed API responses during every
UI test. That is what separates "the element is missing because the page broke" (product) from
"the element is missing because the selector is stale" (automation).

Known defects are marked with `test.fail()` and listed apart as **known issues**. If one stops
reproducing, the run fails and asks for the marker to be removed, so a fix is never missed and a
known bug is never counted as new.

## What the tests found

- **A product defect, now fixed.** `GET /api/lookup` returned `404`, not `405 Method Not Allowed`:
  Go's router sent it to the static file handler registered on `GET /`, and `PUT` got an `Allow`
  header listing `GET`. It was tracked here with `test.fail()` until
  [Address Lens PR #2](https://github.com/Jest-Test-Team/address-lens/pull/2) fixed it; the tests
  now check for `405` with `Allow: POST`.
- **An automation bug, caught by the triage.** The first version filtered result cards by the text
  "OFAC", but GoPlus's card mentions OFAC in its caveat, so the selector matched two cards. The
  triage labelled it `ambiguous-selector`; the fix filters on the card's title.
- **Back-to-back runs collide.** The rate-limit test uses up the minute's quota, so a run started
  right after it had its lookups refused and timed out. Fixes: lookups wait out `Retry-After` and
  extend their own timeout; a rate-limited timeout is an environment verdict; Jenkins disallows
  concurrent builds.
- **A broken test file once reported "0 failed".** A spec that doesn't parse loads no tests, and the
  first triage report counted that as a clean run. The reporter now records load errors as
  automation failures.
- **The latency script once timed refusals.** Right after a test run, every lookup it measured was a
  fast `429`. It now waits out a 429 and measures again, and fails on server errors.

## Latency

`scripts/latency.js`, one run each:

| Measured | Public site (Render free tier) | Own instance (Docker, local) |
|---|---|---|
| first request | **12.9 s** (waking a sleeping service) | 21 ms |
| healthz, p50 / p95 | 155 / 233 ms | 0 / 1 ms |
| invalid lookup, p50 / p95 | 154 / 229 ms | 1 / 3 ms |
| real lookup, uncached | not measured (quota) | 240–480 ms |
| real lookup, cached, p50 / p95 | not measured (quota) | 1 / 5 ms |

Set `P95_BUDGET_MS` to fail the build when a cheap endpoint's p95 goes over budget.

## Run it

```bash
npm ci && npx playwright install chromium

npm run test:unit                                             # triage rules
BASE_URL=https://address-lens.onrender.com npx playwright test # public site, safe tests only
OWN_INSTANCE=1 npx playwright test                            # an instance on :8080, everything
node scripts/latency.js
```

### Jenkins

```bash
JENKINS_ADMIN_PASSWORD=choose-one docker compose up --build
```

This starts Address Lens (built from its repository) and a Jenkins that configures itself: plugins
from `ci/jenkins/plugins.txt`, the admin user and the `address-lens-e2e` pipeline job from
`ci/jenkins/casc.yaml`, no setup wizard. Open http://localhost:8090, sign in as `admin` and run the
job. The pipeline is the `Jenkinsfile`: install → triage-rule unit tests → API and UI tests →
latency, then JUnit results, archived artifacts and the triage printed in the log.

`REPO_URL=file:///src` makes Jenkins build the local checkout instead of GitHub.

## Layout

```
tests/api/          API contract and real lookups
tests/ui/           browser tests, including intercepted-API error handling
tests/rate-limit/   runs last, own instance only
tests/unit/         triage rules
lib/triage.js       the rules
lib/fixtures.js     page fixture that records JS errors, CSP violations, failed API calls
lib/lookup.js       lookup helper that waits out the rate limit
reporters/triage.js writes results/triage.md and triage.json
scripts/latency.js  latency measurement
Jenkinsfile, ci/jenkins/  pipeline and a self-configuring Jenkins
```

---

## 中文說明

[English](#address-lens-e2e) | **中文**

替 [Address Lens](https://github.com/Jest-Test-Team/address-lens) 寫的 UI、API 和延遲測試。用 Node.js
和 Playwright 寫，由 Jenkins（pipeline 和 Jenkins 設定都寫成程式碼）和 GitHub Actions 執行。

每次有測試失敗，都會自動**分類**：是產品的 bug、自動化測試本身的問題，還是環境的問題，並寫出是哪一條規則判斷的。

### 兩種測試目標

正式站是真的服務，有真的限制：Chainabuse 一個月大約 10 次，網站每個 IP 每分鐘 10 次查詢。所以：
- **自己起的服務**（`OWN_INSTANCE=1`）：全部都跑，包含會真的查外部來源的測試和限流測試。
- **正式站**：只跑不會呼叫外部來源的測試；遇到 429 會等它解除，並延長那個測試的時限。

### 失敗分類怎麼判斷

- **環境**：測試前健康檢查就失敗、連不上、目標回 429/502/503/504、被限流後逾時。
- **自動化**：測試程式自己出錯、選擇器對到多個元素、頁面完全正常（沒有 JS 錯誤、API 沒失敗）卻找不到元素。
- **產品**：頁面丟出 JS 錯誤或 API 失敗、目標回傳的值不對。
- **需要人看**：單純逾時、已知問題突然不再重現、沒有任何規則符合。

UI 測試的 fixture 會記錄每個測試期間的 JS 錯誤、CSP 違規和失敗的 API 回應，這就是用來分辨「元素不見是因為頁面壞了」（產品）和「元素不見是因為選擇器過期」（自動化）的依據。

### 測試找到的問題

- **產品 bug，已修好**：`GET /api/lookup` 回 `404` 而不是 `405`。先用 `test.fail()` 標成已知問題，之後在 [Address Lens PR #2](https://github.com/Jest-Test-Team/address-lens/pull/2) 修好，測試改成檢查 `405` 和 `Allow: POST`。
- **測試檔壞掉時曾顯示「0 個失敗」**：語法錯誤的測試檔一個測試都載入不了，分類報告卻當成全部通過。現在載入失敗會被判為自動化問題。
- **自動化 bug，被分類系統抓到**：選擇器用「OFAC」文字找卡片，但 GoPlus 的卡片說明裡也有 OFAC，對到兩張。分類判定為 `ambiguous-selector`。
- **連續執行會互相干擾**：限流測試會把這一分鐘的額度用完，緊接著的下一輪就被擋。修法：等待 `Retry-After` 並延長時限、被限流後逾時判為環境問題、Jenkins 禁止同時執行兩個 build。
- **延遲腳本曾經在量 429**：剛跑完測試時量到的全是很快的拒絕。現在遇到 429 會等它解除再重量。

### 延遲

正式站第一個請求要 **12.9 秒**（Render 免費方案從休眠中喚醒），之後 p95 約 230 ms。
