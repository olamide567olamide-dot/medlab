# Database

The application database is PostgreSQL. This repository previously had no
configured database URL, schema, migrations, or table definitions; the initial
migration creates a new schema and does not drop or rename existing objects.
`schema_migrations` records which numbered SQL migrations have run.

## Tables

| Table | Purpose |
| --- | --- |
| `users` | Account name/email, password hash, account status, assigned role, login lockout state, optional encrypted TOTP secret, and consent/verification times. |
| `profiles` | Optional user discipline, level, country, institution, language, and unit preferences. |
| `verifications` | Hashed, expiring email, password-reset, or professional verification tokens. |
| `cases` | Current version of a teaching case, limited to de-identified scenario content. |
| `case_versions` | Immutable-by-convention snapshots of case revisions. |
| `assessments` | A learner's structured response and optional score for a case. |
| `ai_sessions` | A question, structured decision-support answer, model identifiers, sources, and latency. |
| `feedback` | A rating or comment associated with an AI session or assessment. |
| `saved_items` | A user's saved case or published content page. |
| `notifications` | User-facing notification content and read state. |
| `consent_records` | Versioned account or pseudonymous anonymous consent decisions and optional withdrawal time. |
| `audit_logs` | Minimal actor/action/entity metadata; no request bodies or raw network addresses. |
| `content_pages` | Locale-specific educational and informational content. |
| `knowledge_records` | Reviewed, versioned source records and publication metadata for the RAG corpus. |
| `conditions` | Condition-specific structured fields linked to a knowledge record. |
| `symptoms` | Symptom-specific structured fields linked to a knowledge record. |
| `lab_tests` | Laboratory-test fields and interpretation data linked to a knowledge record. |
| `medicines` | Medicine names, uses, and safety details linked to a knowledge record. |
| `guidelines` | Guideline content linked to its source record. |
| `nursing_content` | Nursing frameworks and care content linked to a source record. |
| `public_health_content` | Public-health content linked to a source record. |
| `knowledge_passages` | Split text passages, PostgreSQL full-text vectors, and pgvector embeddings. |
| `auth_sessions` | Hashed opaque session tokens with expiry and revocation state. |
| `verification_requests` | Student ID or professional licence submissions, encrypted at rest and reviewable only by admins. |

All application tables use UUID primary keys and `timestamptz` timestamps.
PostgreSQL stores `timestamptz` instants in UTC. Foreign keys are indexed where
they support lookups; mutable tables update `updated_at` through a trigger.
Migration `003_anonymous_consent.sql` keeps existing account-linked consent rows
intact and permits a browser-generated anonymous subject UUID for cookie choices
made before sign-in. Essential, analytics, and functional choices are stored as
separate versioned records; new choices close the prior active records.
Migration `004_structured_case_data.sql` adds constrained JSONB case payloads to
`cases` and `case_versions` without removing the existing compatibility columns.
The authenticated `/v1/cases` API owns draft cases by user and stores vitals and
supported glucose results in canonical Celsius, kilograms, and mmol/L. Drafts
created before sign-in remain in browser storage until a user saves them to an
account.

Migration `005_knowledge_base.sql` creates the seven domain tables, shared
provenance records, and `knowledge_passages` with PostgreSQL full-text search
and pgvector cosine embeddings. Each record links to its category table and
stores source URL, license, version, retrieval date, evidence level, reviewer,
review date, discipline/country filters, and publication status. Records
without complete source and review metadata are not searchable, even if a
database operator has set their status to `published`.

The authenticated `POST /v1/ask` API uses hybrid keyword/vector search over
published passages and returns source metadata for citations. It continues to
save validated structured answers in the existing `ai_sessions` table.
`ai/rag/` imports CSV, JSON, and `.xlsx` files from `data/knowledge/`, or rows
from a configured PostgreSQL source view/table. Importing is idempotent;
`npm run knowledge:reingest` forces passage and embedding regeneration.
`npm run knowledge:report` reports incomplete source and review metadata.
Configure pgvector on the target PostgreSQL server before applying migration
005. Re-ingest the full corpus after changing `AI_EMBEDDING_MODEL`,
`AI_EMBEDDING_DIMENSIONS`, or the embedding provider.

`AI_PROVIDER=mock` selects deterministic development/test text and embeddings.
`AI_PROVIDER=openai-compatible` selects the configurable OpenAI-compatible
adapter; set `AI_MODEL`, `AI_EMBEDDING_MODEL`, `AI_BASE_URL`, and (when required
by the endpoint) `AI_API_KEY` in the server's `.env`. The adapter enforces a
timeout and bounded retries. `AI_API_KEY` must never be copied into browser
assets or logs. Configure a production provider explicitly; do not treat mock
output or embeddings as clinical decision support.

## Privacy and safety

Seed data is synthetic and uses reserved `.test` email addresses. Seeded users
have no password hashes and cannot sign in. Cases must contain simulated or
de-identified teaching data only: do not put names, phone numbers, addresses,
record numbers, exact birth dates, or other identifying details in case text,
JSON fields, AI questions/answers, feedback, or audit metadata. The schema
deliberately has no patient-identity columns. Application code must still
validate and de-identify free text before it is stored or sent to an AI service.

Passwords belong only in `users.password_hash` after secure password hashing.
Verification tokens belong only as hashes. Database connection details belong
in the local `.env` file and must never be placed in frontend assets.
Student ID and licence numbers are AES-256-GCM encrypted using
`APP_ENCRYPTION_KEY`; the key must be backed up securely and rotated with a
planned data re-encryption process. The first admin role must be assigned by a
trusted database operator; public registration never accepts a role.

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to a PostgreSQL database
   you control. Generate `APP_ENCRYPTION_KEY` with
   `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`,
   configure the SMTP values, `SUPPORT_EMAIL`, AI provider/embedding settings,
   and allowed origins, and do not commit `.env`.
3. Run `npm run db:migrate` to apply pending numbered migrations.
4. Run `npm run db:seed` to insert three synthetic users and five synthetic cases.
   The seed is safe to rerun and does not overwrite existing rows.
5. Add reviewed, appropriately licensed files to `data/knowledge/`, then run
   `npm run knowledge:import` and review `npm run knowledge:report` before
   publishing records.

The migration and seed commands fail with a non-zero exit code if configuration
or database access is unavailable. Neither command logs the connection string.
