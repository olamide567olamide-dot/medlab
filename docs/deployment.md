# Staging and production deployment

This guide uses Render web services and managed PostgreSQL as an example. Use
the same separation, secret handling, migrations, and restore checks on other
Node hosting providers.

## Environments

Create separate staging and production web services and managed PostgreSQL
databases. Do not reuse user accounts, database credentials, encryption keys,
email credentials, or AI credentials between environments. Staging data must
be synthetic; do not copy production cases or user data into it.

Configure each web service to use:

- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/health`
- Node.js: 22 LTS or a newer supported LTS release

Set migrations as a pre-deploy/release command where the host supports it:
`npm run db:migrate`. First take a backup, review the migration, and confirm the
application version is compatible with the schema. Do not run migrations from
multiple web-service instances at startup. Rollbacks should use a compatible
application release; do not drop or reverse data without an approved recovery
plan.

## Secrets and configuration

Set environment variables in the hosting provider's secret/environment
settings, never in source control or `public/`. Start from [.env.example](../.env.example)
and configure all required application values, including:

- `DATABASE_URL`, `APP_BASE_URL`, and `CORS_ORIGINS`
- `APP_ENCRYPTION_KEY` (a base64-encoded random 32-byte key)
- SMTP settings: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
  `SMTP_PASS`, `EMAIL_FROM`, and `SUPPORT_EMAIL`
- `NODE_ENV=production`, `PORT`, session and authentication limits
- `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL`, and AI timeouts/retries
- `AI_EMBEDDING_MODEL` and `AI_EMBEDDING_DIMENSIONS`
- `DRAFT_RETENTION_DAYS` and `AI_SESSION_ANONYMIZE_DAYS`
- Optional `SENTRY_DSN`

Use the provider's internal/private database connection URL when available and
require TLS for remote database connections. Set exact public origins in
`CORS_ORIGINS`. Keep the encryption key separate from database backups; losing
or rotating it without a planned re-encryption will make existing encrypted
content unreadable. Restrict access and retain a protected recovery copy.

Set a real hosted AI provider for production; the application rejects the mock
provider in production. Keep all AI credentials server-side.

### Using Groq

In Render, set `AI_PROVIDER=groq` and `GROQ_API_KEY` to a Groq API key.
`GROQ_MODEL` is optional and defaults to `openai/gpt-oss-120b`;
`GROQ_BASE_URL` defaults to `https://api.groq.com/openai/v1`. The provider uses
Groq chat completions and makes no network call during startup.

Groq chat does not provide this app's embeddings. Groq mode uses the existing
local hash embedding implementation for retrieval. Re-ingest the knowledge
corpus with `npm run knowledge:reingest` when switching embedding models so
stored vectors match the active retrieval provider.

## Release sequence

1. Deploy and test staging against its own database.
2. Run `npm test`, `npm run lint`, `npm run ai:eval`, and the smoke tests.
3. Back up production and verify a recent backup is restorable.
4. Apply reviewed backward-compatible migrations as the release command.
5. Deploy the production service and verify `/health`, login, case access, and
   the configured AI provider.
6. Monitor errors, latency, and uptime before promoting additional instances.

The `/health` endpoint checks that the application can query its database.
Configure an external uptime monitor (for example Better Stack, UptimeRobot, or
an equivalent service) to check `https://<production-origin>/health` every
few minutes. Alert on sustained failures; do not expose database details in the
health response.

## Backups and restore

Enable managed PostgreSQL automated backups in the provider dashboard for both
environments. For production, choose a plan/retention window that meets the
approved recovery-point and recovery-time objectives; verify whether point-in-
time recovery is included. Restrict backup access and confirm provider
encryption and retention settings. Back up the encryption key separately in an
approved secrets vault; database backups alone are insufficient to recover
encrypted case and AI text.

The weekly GitHub restore-test workflow is configured in
[quality-and-delivery.md](./quality-and-delivery.md). It dumps staging and
restores into a dedicated empty disposable database using
`npm run db:restore-test`. Create a dedicated target database and set the two
workflow secrets; never point the target at production or at the staging source.
The target is not cleaned or overwritten by the script.

At least quarterly, restore an actual managed provider snapshot to a new
isolated staging database. Verify migrations, core tables, application startup,
and a synthetic signup/case/AI smoke flow. Record the restore duration and
findings without copying case content into tickets. Validate recovery procedures
before relying on them.

## Error monitoring and alerts

Create a Sentry project for the Node service and set `SENTRY_DSN` as a server
secret. The integration sends unhandled server errors only when configured.
Request bodies, query strings, headers, and breadcrumbs are removed from Sentry
events; default PII collection is disabled. Review the Sentry project's data
retention, access, region, and alert settings before enabling it. Alert on new
production errors and sustained error-rate increases. Do not attach patient
text, credentials, tokens, or database connection strings to events.

Keep uptime checks separate from Sentry: monitor `/health` from outside the
hosting provider, alert a monitored on-call channel, and periodically confirm
that the alert route itself works.
