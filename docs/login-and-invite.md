# Login & Invite System

## Invite links (PINs)

Each main guest gets a PIN: **initials + 4 unambiguous characters** (e.g. Phil
Disanto → `pd7k2m`). It is stored in the **hidden `InvitePin`** column of the
`GUESTS` tab. Hidden columns are fully readable/writable via the Sheets API.

- **Not one-time use.** Works on any number of devices/sessions.
- **Reset:** delete the `InvitePin` cell; it regenerates on the next uncached
  content load (`/api/content`).
- **Who gets one:** main guests only. `TEST`, `KIDS`, and `Is+1` rows are skipped.
- **URL:** `https://abhayandrebecca.com/invite/<code>` (optionally `/#gallery`).
  - Shows “Verifying…”, then drops the code, saves the profile on the device,
    and scrolls to the section (or hero if not applicable).
  - Already signed in? The code is not re-checked; the slug is still followed.
  - Invalid/too-short → shake + fallback sign-in options + Contact. If the
    initials match exactly one guest, that guest is pre-selected.
  - Input is sanitized: case, spaces, punctuation, newlines, emoji are ignored.

Resolver: `GET /api/invite/[code]` (returns the guest + mints the session
cookie; suggests a guest on initials-only match).

## Login analytics

Every sign-in method writes events to the **`LOGIN_EVENTS`** tab (auto-created):

`Timestamp | GuestId | Name | Method | Status | AttemptId | DurationMs | Detail | Alerted`

- `Method`: `google`, `phone`, `email_code`, `email_link`, `invite`, `unknown`.
- `Status`: `attempt`, `success`, `failure`.
- `AttemptId` groups a flow across methods (sessionStorage) so we can measure
  first-attempt → eventual success.

### 15-minute alerts
`.github/workflows/login-alerts.yml` runs `scripts/login-alerts.mjs` every 15
minutes. It emails any attempt group that failed and never succeeded within 15
minutes (all methods), then marks those rows `Alerted=yes` to avoid repeats.
> Cost note: a 15‑minute schedule is ~96 runs/day. If GitHub minutes matter,
> loosen the cron or fold it into an existing workflow.

### Daily report
`scripts/daily-report.mjs` now includes **all-time running totals** (attempts,
successes, failures, average time to success), a **per-method** breakdown, and
**critical login failures from the last 7 days** in every daily email.

## Random guest audit (read-only, no SMS)

```bash
node --env-file=.env scripts/audit-random-users.mjs --limit=25 [--seed=123]
```

Randomly samples real guests and verifies their expected wedding access + PIN
coverage. It never signs in and never calls Firebase, so **no SMS/email is ever
sent**. It refuses any `--signin/--sms` flags.

## Test commands

- `npm test` — unit/component (fast).
- `npm run test:browser` — Playwright (mobile + desktop, mocked network).
