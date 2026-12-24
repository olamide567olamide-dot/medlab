# Database

The application database is PostgreSQL. This repository previously had no
configured database URL, schema, migrations, or table definitions; the initial
migration creates a new schema and does not drop or rename existing objects.
`schema_migrations` records which numbered SQL migrations have run.

## Tables

| Table | Purpose |
| --- | --- |
| `users` | Account name/email, password hash, account status, assigned role, login lockout state, optional encrypted TOTP secret, and consent/verification times. |
| `profiles` | Optional user discipline, level, country, institution, language, unit, guideline-region, and preferred data-region settings. The data-region value is a deployment preference; it does not route or move stored data by itself. |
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
| `learning_tracks` | Published or draft discipline learning tracks and difficulty levels. |
| `learning_cases` | Editable simulated cases, unfolding steps, expert reasoning, and sources. |
| `quiz_questions` | Editable quiz bank questions, explanations, sources, and difficulty. |
| `learning_attempts` | User-owned case and quiz attempts, scores, and sourced feedback. |
| `learning_certificates` | Track completion records and optional accreditation identifiers. |
| `community_spaces` | Discipline/topic community spaces. |
| `community_posts` | Community discussions, with hidden/deleted moderation states. |
| `community_comments` | Nested post comments and moderation states. |
| `community_reactions` | Member reactions on posts or comments. |
| `community_follows` | Space/post follow subscriptions. |
| `community_case_rooms` | Invite-based multidisciplinary rooms over de-identified cases. |
| `community_case_room_members` | Accepted/invited room members and role perspectives. |
| `community_case_contributions` | Discipline-specific room contributions. |
| `community_reports` | Reports on posts, comments or contributions. |
| `community_moderation_actions` | Hide, warn and ban actions by moderators/admins. |
| `community_appeals` | Appeals against moderation actions. |
| `auth_sessions` | Hashed opaque session tokens with expiry and revocation state. |
| `verification_requests` | Student ID or professional licence submissions, encrypted at rest and reviewable only by admins. |
| `newsletter_subscriptions` | Email newsletter consent and confirmation state; confirmation tokens are stored only as hashes and expire after 24 hours. |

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
Newsletter addresses are stored only after an explicit consent checkbox is
submitted; a separate email confirmation is required before the address is
confirmed. The application stores only a hash of the confirmation token.
Student ID and licence numbers are AES-256-GCM encrypted using
`APP_ENCRYPTION_KEY`; the key must be backed up securely and rotated with a
planned data re-encryption process. The first admin role must be assigned by a
trusted database operator; public registration never accepts a role.

## Privacy operations

Migration `010_privacy_compliance.sql` adds a region preference, a 30-day
account-deletion request timestamp, and encrypted-payload columns for private
case and AI-session content. New private case payloads and AI-session questions
and answers use AES-256-GCM with `APP_ENCRYPTION_KEY`; compatibility columns for
new writes contain placeholders rather than case narratives. Verification
documents and TOTP secrets are also encrypted by the application. Database
backups must be protected separately, and the encryption key must not be
stored in the database or frontend.

After applying migration 010 to an existing database, run
`npm run privacy:encrypt-existing` once before returning the database to normal
service. It encrypts existing private cases, case versions, and AI-session
questions/answers, clears their plaintext compatibility fields, and prints
counts only. Back up the database and encryption key first. Do not discard the
key: encrypted data cannot be recovered without it.

`/api/privacy/export` returns the authenticated user's account data as JSON and
records an access event in `audit_logs`. `/api/privacy/deletion` schedules
deletion after 30 days; the account owner can cancel during the grace period.
The retention task deletes private draft cases older than
`DRAFT_RETENTION_DAYS` and anonymizes old AI-session text after
`AI_SESSION_ANONYMIZE_DAYS` (both default to 365 days). Schedule
`npm run privacy:retention` with the deployment's trusted scheduler and monitor
its exit status. The task records aggregate counts, not case content.

Session cookies are always `Secure`, `HttpOnly`, and `SameSite=Lax`; local
development should use localhost or HTTPS. The selected `profiles.data_region`
is stored for future deployment routing only. Hosting, backup, processor, and
transfer location must be enforced by infrastructure configuration and
verified independently; selecting a region in the profile does not provide
data residency.

See `docs/breach-response-checklist.md`,
`docs/data-protection-impact-assessment-template.md`, and
`docs/compliance-checklist.md`. They are operational drafts marked TODO for
legal review, not legal advice or claims of compliance.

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
