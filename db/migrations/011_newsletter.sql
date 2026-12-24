CREATE TABLE newsletter_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  consented_at timestamptz NOT NULL DEFAULT now(),
  consent_version text NOT NULL,
  confirmation_token_hash text UNIQUE,
  confirmation_expires_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT newsletter_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT newsletter_email_length CHECK (length(email) BETWEEN 3 AND 320)
);

CREATE INDEX newsletter_subscriptions_pending_expiry_idx
  ON newsletter_subscriptions (confirmation_expires_at)
  WHERE confirmed_at IS NULL;

CREATE TRIGGER newsletter_subscriptions_set_updated_at
  BEFORE UPDATE ON newsletter_subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
