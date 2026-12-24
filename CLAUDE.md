# Money Tracker — guide for AI agents (and humans)

Personal finance PWA for one user (Arm). Phone + laptop. Amounts are Thai baht (฿) unless stated.
Read this before changing anything. `ROADMAP.md` has the plan; `project-progress.md` the history.

## Architecture

| Part | Where | Notes |
|---|---|---|
| Front end | `index.html` + `css/app.css` + `js/*.js` | Plain browser scripts, **no build step, no modules, no frameworks**. `index.html` loads `js/*.js` with `<script>` tags; all functions are global so `onclick="…"` works. |
| PIN lock | `js/lock.js` (crypto + vault, pure) + `js/lockscreen.js` (screens, auto-lock) | The access token, the offline cache and the queue are stored **encrypted** (AES-GCM, key from the PIN via PBKDF2, only in memory while unlocked). Never store them, or any other data, in plain `localStorage`. Nothing is requested or drawn while locked. Face ID (`js/bio.js`): a passkey's PRF secret encrypts the PIN (`moneyLockBio_v1`, `lockBioSeal`); unlocking with Face ID decrypts the PIN and opens the vault as typing it would. Change PIN turns it off; a wipe removes it. |
| Offline shell | `sw.js` | Network-first for the app's own files. Bump `CACHE` when you add/rename a cached file. Apps Script calls are never cached. |
| Back end | `src/*.gs` (Google Apps Script) | One web app, `doPost` → `route(p)` in `src/02_api.gs` dispatches on `p.action`. Files are numbered: Apps Script loads them in name order and they share **one global scope**. |
| Database | Google Sheet "Money Tracker" | One tab per data type. Column layout is documented at the top of `src/00_config.gs`. |
| Hosting | GitHub Pages | `https://kaninm18-prog.github.io/money-tracker/` — pushing to `main` publishes the front end. |

Data flow: app → `api(payload)` in `js/core.js` → POST to the Apps Script URL (with the access token) → `route()` → sheet.
Writes made offline are queued and replayed (`QUEUEABLE` in `js/core.js`); adds carry a client id so a replay never duplicates a row.

## Money rules (don't break these — they have tests)

- Expenses and Income `Amount` is always **THB**. Foreign-currency spending also stores `OrigAmount` + `Currency`.
- Accounts have `Currency` (default THB) and `Rate` (THB per 1 unit, set by hand or by the daily price refresh). Balances are in the account's own currency; `balanceThb` / `totalBalance` are THB.
- Salary (`src/26_salary.gs`, `js/salary.js`): the gross pay is an Income row; each deduction (tax, social security, provident fund, other) is an Expenses row with `Kind` = `deduction` on the same date and account, so the account moves by the net. Deductions are **not spending**: totals, budgets, trends, category detail and suggestions leave them out (`isDeduction`); the month net and the year surplus subtract them; the savings rate is of take-home pay (income − deductions). A salary line can also be `Extra income` (one more Income row) or a `Company-paid benefit` (Income row + a deduction of the same amount: the balance doesn't move); a line with `ask` has no saved amount and must be typed in on the card. Nothing is added by itself: the pay-day card waits for Add or Skip.
- Transfers: `Amount` is in the **From** account's currency; optional `ReceivedAmount` in the **To** account's currency. A transfer never changes the total.
- Receivables: lending takes the full amount out of the account; each repayment (`ReceivableRepayments`) puts money into the account it was received in. A receivable settles automatically when nothing is left. Old settled receivables without repayments count as fully returned.
- Investments live in the **Wealth Planner** app. A broker is a **linked investment account** (`LinkedTo`): its balance is the Wealth Planner's value (`_Export_Values`, cached if unreadable), a transfer into it never changes the total, and its own income/spending/receivables are not added on top. Dividends sync in as Income rows (`WD…` Ids, from `_Export_Dividends`). Net worth = accounts + receivables. See `docs/stage-4-plan.md`.

## Working on the code

- Commands (run from the repo root):
  - `npm ci` — install tools (ESLint) once
  - `npm test` — back-end tests: the real `src/*.gs` against a fake Google Sheet (`tests/harness.js`). No network, no real data.
  - `npm run lint` — ESLint, bug-focused. Errors fail CI; warnings don't.
  - `npm run check` — both. **Run it before every commit.**
  - `npm run check:browser` — the browser checks (`tests/browser/`): PIN lock, account groups, projects, Face ID (virtual authenticator), recurring bills to enter, salary, the category/account pickers, category detail and the phone/laptop layout in real Chromium (needs Playwright). Backend answered by the fake sheet via `page.route`. CI runs them on every push and PR (job `browser`).
- Style: match the surrounding code — `var`, `function(){}` callbacks, small helpers, short comments that explain *why*. Keep the front end working on older phones (no syntax newer than what's already used).
- New back-end action: add a `case` in `route()` (`src/02_api.gs`) + the function in the right feature file + a test. The front end should handle `Unknown action` (old backend) with a toast telling the user to redeploy.
- New sheet column: append at the end and add the header with `ensureHeaders(sh, col, [...])` so existing sheets keep working. Never reorder or remove columns.
- Edits/deletes find rows by `Id` via `resolveRow()`; keep that — rows move when another device deletes something.
- Every change to money logic needs a test in `tests/*.test.js`.

## Deploying

- Front end: push to `main` → GitHub Pages.
- Back end: push to `main` → `.github/workflows/deploy-backend.yml` runs lint + tests, backs up the live Apps Script code (artifact, 90 days), uploads `src/*.gs` with clasp and updates the **existing** deployment (URL never changes).
- `.github/workflows/checks.yml` runs lint + tests, and the browser checks (with Playwright 1.63.0), on every push and pull request.
- **Never edit code in the Apps Script editor** — the next deploy overwrites it. The repo is the only source.

## Rules for agents

1. **Never read or write the live Google Sheet or call the live Apps Script URL.** Test against the fake sheet only.
2. **Never commit personal files.** This folder also holds bank exports, statements and import files (see `.gitignore`). Don't open them unless the task is about them, and never add them to git. Check `git status` before committing.
3. Never put secrets (tokens, deployment IDs, the Apps Script URL) in code, commits or logs.
4. Work on a branch and open a pull request unless told to commit to `main`. Never force-push. Never rewrite pushed history.
5. Keep changes small and focused; one topic per commit. Say what you changed and how you checked it.
6. Don't change the money rules above without being asked — if a task seems to need it, stop and explain.
7. Add a line to `CHANGELOG.md` for anything the user would notice, and set `APP_VERSION` in `js/core.js` to the newest changelog date (a test checks they match).
8. Commit messages end with the attribution lines given in your session (if any).
