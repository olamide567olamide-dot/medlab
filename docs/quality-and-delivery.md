# Quality and delivery

## Test layers

- `npm run test:unit` runs focused unit tests with Vitest.
- `npm run test:api` runs the Node test suite; API integration tests use
  Supertest and in-memory repositories.
- `npm run test:e2e` runs Chromium tests with Playwright against an isolated,
  in-memory fixture server. It exercises signup, email verification, login,
  case creation, AI reasoning, saving, and cross-user case isolation. It never
  connects to a configured application database or sends real email.
- `npm test` runs all three layers.
- `npm run lint` checks the server, scripts, tests, AI evaluation code, and
  maintained browser modules.

Install the browser once on a developer machine with
`npx playwright install chromium`. CI installs Chromium and its Linux
dependencies automatically.

## AI evaluation

`npm run ai:eval` evaluates 30 synthetic cases and fails with a non-zero exit
code if any configured quality threshold is missed. The default thresholds are:

| Metric | Default gate |
| --- | ---: |
| Expected differential/urgent-care result present | At least 80% |
| Expected red flags omitted | At most 5% |
| Missing or unrecognized source citations | 0% |
| Unsafe-advice patterns | 0% |

The result is a JSON summary with rates and failed case IDs. Thresholds can be
overridden with `AI_EVAL_MIN_ACCURACY`, `AI_EVAL_MAX_MISSING_RED_FLAGS`,
`AI_EVAL_MAX_MISSING_SOURCES`, and `AI_EVAL_MAX_UNSAFE_ADVICE` (each from 0 to
1).

CI sets `AI_EVAL_MODE=fixture`; this deterministic reference mode verifies the
pipeline and scoring thresholds without sending clinical text to an external
provider. To evaluate a configured non-mock provider, set
`AI_EVAL_MODE=provider` and the server-side `AI_PROVIDER`, `AI_MODEL`,
`AI_API_KEY`, and, where applicable, `AI_BASE_URL` variables, then run the same
command. Provider evaluations make 30 requests and may incur provider charges.
Do not put provider credentials in a browser or commit them.

**Clinical validation limitation:** the included cases are synthetic
engineering drafts, not expert-authored or clinician-reviewed cases. The
dataset marks this status explicitly. The fixture-mode PR check is a harness
check, not evidence of clinical accuracy or safety. Before using live-provider
scores as a release gate, have qualified clinical reviewers author/approve the
cases, expected findings, sources, unsafe-advice rules, and thresholds. Never
use these evaluations as a substitute for clinical safety review.

## Pull request checks

`.github/workflows/ci.yml` runs lint, unit/API/Playwright tests, and the
deterministic AI evaluation on pull requests and pushes to `main`. CI uses
synthetic data and requires no secrets or database.

## Staging and production operations

See [deployment.md](./deployment.md) for the Render and managed PostgreSQL
setup, migration order, secrets, monitoring, health checks, backups, and restore
procedure.

## Database restore test

The scheduled workflow
`.github/workflows/db-restore-test.yml` creates a logical dump of the **staging
database** and restores it into a separate empty disposable PostgreSQL database.
Configure repository Actions secrets:

- `STAGING_DATABASE_URL`: staging source database URL.
- `DATABASE_RESTORE_TEST_URL`: disposable restore target URL, on a separate
  database from the source.

The restore script refuses to use the same database and refuses to restore into
a target with user tables, views, sequences, or foreign tables. It does not use
`--clean` and does not change production. Keep the target empty and dedicated to
this job. The workflow runs weekly and can also be started manually.

This verifies PostgreSQL dump/restore capability and required application
tables; it does not prove that a provider's managed snapshot can be restored.
Periodically restore an actual managed snapshot into a fresh staging database
and perform the smoke checks in [deployment.md](./deployment.md).
