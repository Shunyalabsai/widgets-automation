# Shunyalabs www automation — operations handover guide

This document is for the person who **owns day-to-day operations** of the automation after handover: schedules, secrets, failures, and updates when production changes.

---

## 1. What this system does

Automated **production (prod)** checks for **www.shunyalabs.ai**:

| Layer | What we verify |
|--------|----------------|
| **Website** | Key marketing pages, homepage demos (Listen / Speak / Translate / Voice agent), contact form UI |
| **Playground** | Signed-in UI (Clerk): Horizon variants, Speak, Translate, Resonance route, feedback API |
| **Backend API** | Same routes the playground uses: speech token, STT, translate, TTS |
| **Daily E2E (API)** | Contact form email via `/api/site/send-mail` (automation secret; once per 24h) |
| **Optional daily E2E** | Resonance demo call API (morning run only; needs backend contract + secrets) |
| **Hourly health** | Lighter API smoke; **email only on failure** |

**Live dashboard (stakeholders):** https://shunyalabsai.github.io/widgets-automation/

**GitHub repo:** https://github.com/Shunyalabsai/widgets-automation

**Target environment:** `prod` → `https://www.shunyalabs.ai/` (config in `tests/config/environment.js`).

---

## 2. Architecture (how a scheduled run works)

```mermaid
flowchart LR
  subgraph scheduler [Google Apps Script]
    T1[triggerRunTestsMorning]
    T2[triggerRunTests]
  end
  subgraph github [GitHub Actions]
    W[Scheduled Widget Tests GAS]
    H[API Health Check hourly]
    P[Deploy Dashboard Pages]
  end
  subgraph outputs [Outputs]
    D[docs/ dashboard]
    E[Failure email]
    S[Google Sheet optional]
  end
  T1 -->|repository_dispatch run-tests| W
  T2 -->|repository_dispatch run-tests| W
  W -->|npm test| D
  W -->|on failure| E
  W --> P
  H -->|fail only| E
  W -.->|optional| S
```

**Important:** Full regression is **not** on a GitHub cron. It is started by **Apps Script** calling GitHub `repository_dispatch`. If Apps Script fails (e.g. **401 Bad credentials**), **no run appears** in Actions — but hourly **API Health** may still run on its own schedule.

---

## 3. Schedules (what runs when)

| Trigger | Typical time (IST) | GitHub workflow | What runs |
|---------|-------------------|-----------------|-----------|
| **`triggerRunTestsMorning`** (GAS) | Morning (e.g. ~4–9 AM) | Scheduled Widget Tests (GAS) | Full suite + optional Resonance daily API (`run_daily_resonance: true`) |
| **`triggerRunTests`** (GAS) | Afternoon (e.g. ~5:30 PM) | Same | Full suite **without** Resonance daily call |
| **Manual** | Any time | Actions → Run workflow | Full suite; optional checkbox for Resonance daily |
| **Hourly** | Every hour UTC | API Health Check | API health only; **no email if green** |

Exact trigger times are configured in **Google Apps Script → Triggers** (not in this repo).

---

## 4. Full regression pipeline (`npm test`)

Script: `scripts/run-tests-and-dashboard.sh`

1. **Playground auth once** — Clerk login → `.auth/playground.json` (`tests/global-setup.js`).
2. **Site project** — 32 tests, 1 worker, serial.
3. **Playground project** — 12 tests, signed-in state.
4. **Refresh auth** — `PLAYGROUND_FORCE_AUTH=1` before API (CI always refreshes).
5. **API project** — 9 specs (7 VAK + contact mail + resonance daily).
6. **Merge reports** → `reports/playwright-report.json`.
7. **Generate dashboard** → `docs/` (`scripts/generate-dashboard.js`).
8. **Update Google Sheet** — only if `GOOGLE_SHEETS_WEB_APP_URL` is set (CI).
9. **CI:** commit `docs/` and deploy Pages. **Local:** may auto-commit/push `docs/` if git remote is configured (see script).

**Approximate counts:** 53 tests total — **51 always run** in a normal afternoon run; **2 skipped** when daily secrets/flags are off (contact mail secret, Resonance morning flag).

---

## 5. Test map (where things live)

| Playwright project | Path | Count (approx) |
|--------------------|------|----------------|
| **site** | `tests/site/*.spec.js` | 32 |
| **playground** | `tests/playground/*.spec.js` | 12 |
| **api** | `tests/api/*.api.spec.js` | 9 |
| **health** | `tests/api/health/*.spec.js` | Separate (`npm run health:check`) |

**Key files when prod UI changes:**

- Homepage demos — `tests/pages/shunya-site-page.js`, `tests/config/live-products.js`, `tests/site/home-demos.spec.js`
- Contact form — `tests/pages/contact-page.js`, `tests/site/contact-form.spec.js`
- Playground Listen — `tests/playground/horizon.spec.js`, `tests/pages/playground-page.js`
- Backend URLs — `tests/config/playground-api.js`, `tests/api/helpers/widget-api-client.js`
- Contact / Resonance daily API — `tests/config/contact-automation.js`, `tests/config/resonance-automation.js`

---

## 6. Secrets and configuration

### 6.1 GitHub Actions (repo → Settings → Secrets and variables → Actions)

| Secret | Required | Purpose |
|--------|----------|---------|
| `SHUNYA_TEST_EMAIL` | **Yes** | Clerk QA account for playground + API token |
| `SHUNYA_TEST_PASSWORD` | **Yes** | Clerk password |
| `CONTACT_AUTOMATION_SECRET` | **Yes** (for daily mail test) | `X-Automation-Secret` for `POST /api/site/send-mail` |
| `EMAIL_WEB_APP_URL` | **Yes** (for failure emails) | Google Apps Script web app that sends mail |
| `REPORT_RECIPIENTS` | **Yes** | Comma-separated failure alert addresses |
| `GOOGLE_SHEETS_WEB_APP_URL` | Optional | Sheet updater |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | Optional | Sheet ID |
| `RESONANCE_CALLBACK_PATH` | Optional | e.g. `/api/site/resonance/...` (from backend) |
| `RESONANCE_AUTOMATION_PHONE` | Optional | QA phone for daily call test |
| `RESONANCE_AUTOMATION_SECRET` | Optional | Falls back to `CONTACT_AUTOMATION_SECRET` |

**Never commit secrets.** Use `.env` locally only (gitignored); copy from `.env.example`.

### 6.2 Google Apps Script (separate from GitHub secrets)

Project: typically named **widgets-automation** — code in `scripts/google-scheduler.gs`.

| Script property | Value |
|-----------------|--------|
| `GITHUB_OWNER` | `Shunyalabsai` |
| `GITHUB_REPO` | `widgets-automation` |
| `GITHUB_PAT` | Personal access token with **`repo`** scope |

**Rotate PAT before expiry.** If you see `GitHub dispatch failed: 401 Bad credentials`, update `GITHUB_PAT` and run `triggerRunTests` once in the script editor.

Setup steps: `docs/gas-scheduler-setup.md`.

### 6.3 Local `.env`

```
SHUNYA_TEST_EMAIL=...
SHUNYA_TEST_PASSWORD=...
CONTACT_AUTOMATION_SECRET=...   # optional locally
```

---

## 7. Daily E2E contracts (backend team)

### Contact form email

- **URL:** `POST https://www.shunyalabs.ai/api/site/send-mail` (not `/api/send-mail`)
- **Header:** `X-Automation-Secret`
- **Email in body (exact):** `automated-test@example.com`
- **First run / 24h:** HTTP **200** — “Emails sent successfully”
- **Second run same day:** HTTP **429** — treated as **pass**
- **UI:** `/contact` tests do **not** submit the form (reCAPTCHA); only API E2E sends mail

### Resonance daily call (when backend is ready)

- Morning GAS only: `triggerRunTestsMorning` or workflow_dispatch with Resonance checkbox
- Needs API path + phone + secret (see `tests/api/resonance-daily.api.spec.js`)
- Homepage **Voice agent** tab is **smoke only** (Resonance overview); real call is API-only

---

## 8. Notifications (what emails mean)

| Source | When | Meaning |
|--------|------|---------|
| **GitHub Actions failure report** | Full regression failed | Some tests failed — open dashboard link in email; read “plain English” reasons |
| **API Health Check** | Hourly job failed only | Backend/API issue — not full UI suite |
| **Google Apps Script failure** | `triggerRunTests` errored | **Scheduler did not start GitHub** — usually **bad/expired PAT**; **no new dashboard run** |

Do **not** confuse: green dashboard from a **manual** run while GAS still shows 401.

---

## 9. New owner — routine checklist

### When you take over

- [ ] Confirm access: GitHub repo (maintain), Apps Script project, Gmail/stakeholder list for `REPORT_RECIPIENTS`
- [ ] Verify GitHub secrets exist (section 6.1)
- [ ] Verify GAS script properties + triggers (`triggerRunTests` + `triggerRunTestsMorning`)
- [ ] Run `triggerRunTests` manually in Apps Script; confirm new **repository_dispatch** run in Actions
- [ ] Bookmark dashboard and Actions workflows

### Weekly (light)

- [ ] Skim dashboard pass rate and last run time (expect ~2× per day from GAS if both triggers active)
- [ ] Check Actions: no repeated failures
- [ ] Note PAT expiry date for `GITHUB_PAT`

### When prod / marketing changes

- [ ] If homepage or playground UI changes, run `npm run test:site` or full `npm test` locally
- [ ] Update page objects / selectors (section 5); push to `main`
- [ ] If API paths change, update `tests/config/` and API helpers — coordinate with backend

### When tests fail

1. Open **latest run** on dashboard → failed test names and screenshots (if captured).
2. Check if **API tests passed** while **UI failed** → often marketing page slow load or copy change, not outage.
3. Re-run workflow manually to see if flake.
4. If multiple days fail same test → update automation or file product bug.

---

## 10. Run commands (cheat sheet)

```bash
npm install && npm run pw:install
cp .env.example .env   # fill Clerk credentials

npm test                  # full regression + dashboard (same as CI)
npm run test:site         # website only
npm run test:playground   # playground only (needs auth once: npm test or global-setup)
npm run test:api          # API only (needs .auth from global-setup)
npm run health:check      # hourly health job locally
npm run test:report       # HTML report from last run (reports/html)
```

**CI-equivalent without GAS:** GitHub → Actions → **Scheduled Widget Tests (GAS)** → **Run workflow**.

**Single spec:**

```bash
PLAYWRIGHT_SKIP_GLOBAL_SETUP=1 npx playwright test tests/site/home-demos.spec.js --project=site
```

After changing code, auth for API/playground:

```bash
node -e "require('./tests/global-setup.js')().then(() => process.exit(0))"
export PLAYWRIGHT_SKIP_GLOBAL_SETUP=1
```

---

## 11. Troubleshooting playbook

| Symptom | Likely cause | What to do |
|---------|----------------|------------|
| **No GAS runs for days**; GAS email **401 Bad credentials** | Expired/revoked `GITHUB_PAT` | New PAT → update Apps Script property → manual `triggerRunTests` |
| **Dashboard green** but GAS email **401** | Manual/discord run succeeded; scheduler still broken | Fix PAT anyway |
| **Contact mail test fails 404** | Wrong URL | Must be `/api/site/send-mail` |
| **Contact mail 403** | Bad/missing `CONTACT_AUTOMATION_SECRET` | Fix secret in GitHub |
| **Contact mail 429** | Second run same day | **Pass** — expected |
| **Homepage demo timeouts** | Slow CI or UI redesign | Compare prod manually; update `shunya-site-page.js` / `live-products.js` |
| **All API pass, UI fail** | Not full outage | Classify as timing/UI; check failure email “API/playground passed” note |
| **Playground auth failures** | Clerk creds wrong or session | Rotate test user password; update secrets |
| **API 401/403** | Token/cookies stale | CI refreshes auth before API; check Clerk app status |
| **Hourly health emails** | API down/slow | Check `API Health Check` workflow logs |
| **Ubuntu / Playwright install fail** | Runner image | Workflows pin **ubuntu-24.04** (see workflow comments) |

**Useful links:**

- Latest GAS runs: Actions → **Scheduled Widget Tests (GAS)**
- Health: Actions → **API Health Check**
- Run logs: click failed job → expand **Run tests and update dashboard**

---

## 12. What changed historically (context for handover)

- Automation target is **live www.shunyalabs.ai** + playground + **playground-aligned APIs** (not legacy `widget.shunyalabs.ai` / `/widget/api/vak/*`).
- **Contact form:** browser validation only; daily send via **`/api/site/send-mail`** + automation secret.
- **Homepage (late 2025):** hero **“AI that understands what was actually said”**; demo tabs **Listen / Speak / Translate / Voice agent**; Listen uses **Record live / Sample Clips / Upload File**; Voice agent shows **Resonance overview** (no phone on homepage).
- **Failure emails** correlate UI failures with API/playground when possible (`scripts/failure-reporting.js`).
- **Resonance daily call** infrastructure in repo; **backend path/secrets** may still be pending — test skips until configured.

---

## 13. Who to contact

| Topic | Ask |
|--------|-----|
| **Automation secret, send-mail, Resonance API** | Backend / platform (e.g. contact mail route owner) |
| **Clerk test account / playground access** | Internal QA or DevOps |
| **GAS project ownership** | Whoever owns the Google account that created the Apps Script |
| **Failure email recipients** | Update `REPORT_RECIPIENTS` in GitHub secrets |

---

## 14. Files to know

| File | Role |
|------|------|
| `scripts/run-tests-and-dashboard.sh` | Main CI/local orchestration |
| `scripts/google-scheduler.gs` | Apps Script (copy into GAS project) |
| `scripts/generate-dashboard.js` | Builds `docs/` |
| `scripts/send-daily-report.js` | Failure email content |
| `scripts/failure-reporting.js` | Failure classification for emails |
| `playwright.config.ts` | Projects, timeouts, retries |
| `.github/workflows/scheduled-tests.yml` | Full regression + Pages |
| `.github/workflows/api-health.yml` | Hourly API |
| `docs/gas-scheduler-setup.md` | Short GAS setup |
| `README.md` | Developer setup |

---

## 15. Handover sign-off

| Item | Owner after handover | Date verified |
|------|----------------------|---------------|
| GitHub repo admin / secrets | | |
| Apps Script + PAT + triggers | | |
| Dashboard shared with stakeholders | | |
| Clerk QA credentials documented (password manager) | | |
| `CONTACT_AUTOMATION_SECRET` location documented | | |
| This doc read end-to-end | | |

---

*Last updated for handover: December 2025. Update this doc when schedules, secrets, or prod URLs change.*