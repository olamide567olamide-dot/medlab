CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text,
  account_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (account_status IN ('pending_verification', 'active', 'suspended', 'closed')),
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_length CHECK (length(email) BETWEEN 3 AND 320)
);

CREATE TABLE profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  discipline text,
  level text,
  country char(2) CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  institution text,
  language text NOT NULL DEFAULT 'en',
  units text NOT NULL DEFAULT 'metric' CHECK (units IN ('metric', 'imperial')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verification_type text NOT NULL
    CHECK (verification_type IN ('email', 'password_reset', 'professional')),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT verifications_token_hash_unique UNIQUE (token_hash)
);

CREATE TABLE cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL,
  discipline text NOT NULL,
  age_group text,
  setting text,
  presentation text NOT NULL,
  history jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(history) = 'object'),
  findings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(findings) = 'object'),
  reasoning_question text NOT NULL,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published', 'archived')),
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE case_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  authored_by uuid REFERENCES users(id) ON DELETE SET NULL,
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL,
  discipline text NOT NULL,
  age_group text,
  setting text,
  presentation text NOT NULL,
  history jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(history) = 'object'),
  findings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(findings) = 'object'),
  reasoning_question text NOT NULL,
  change_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT case_versions_case_version_unique UNIQUE (case_id, version)
);

CREATE TABLE assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
  case_version_id uuid REFERENCES case_versions(id) ON DELETE SET NULL,
  response jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(response) = 'object'),
  score numeric(5, 2) CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'submitted', 'reviewed', 'abandoned')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  case_id uuid REFERENCES cases(id) ON DELETE SET NULL,
  assessment_id uuid REFERENCES assessments(id) ON DELETE SET NULL,
  question text NOT NULL,
  structured_answer jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(structured_answer) = 'object'),
  model_name text NOT NULL,
  model_version text NOT NULL,
  sources_used jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources_used) = 'array'),
  latency_ms integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ai_session_id uuid REFERENCES ai_sessions(id) ON DELETE SET NULL,
  assessment_id uuid REFERENCES assessments(id) ON DELETE SET NULL,
  rating smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  feedback_text text,
  category text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feedback_has_target CHECK (ai_session_id IS NOT NULL OR assessment_id IS NOT NULL)
);

CREATE TABLE content_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  locale text NOT NULL DEFAULT 'en',
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(content) = 'object'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_pages_slug_locale_unique UNIQUE (slug, locale)
);

CREATE TABLE saved_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id uuid REFERENCES cases(id) ON DELETE CASCADE,
  content_page_id uuid REFERENCES content_pages(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saved_items_one_target CHECK (
    (case_id IS NOT NULL AND content_page_id IS NULL)
    OR (case_id IS NULL AND content_page_id IS NOT NULL)
  )
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_type text NOT NULL,
  title text NOT NULL,
  body text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type text NOT NULL,
  policy_version text NOT NULL,
  granted boolean NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consent_withdrawal_after_record CHECK (
    withdrawn_at IS NULL OR withdrawn_at >= recorded_at
  )
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX verifications_user_type_idx ON verifications (user_id, verification_type);
CREATE INDEX verifications_expiry_idx ON verifications (expires_at);
CREATE INDEX cases_status_public_discipline_idx ON cases (status, is_public, discipline);
CREATE INDEX cases_created_by_idx ON cases (created_by);
CREATE INDEX case_versions_case_created_idx ON case_versions (case_id, created_at DESC);
CREATE INDEX case_versions_authored_by_idx ON case_versions (authored_by);
CREATE INDEX assessments_user_created_idx ON assessments (user_id, created_at DESC);
CREATE INDEX assessments_case_created_idx ON assessments (case_id, created_at DESC);
CREATE INDEX assessments_case_version_idx ON assessments (case_version_id);
CREATE INDEX ai_sessions_user_created_idx ON ai_sessions (user_id, created_at DESC);
CREATE INDEX ai_sessions_case_created_idx ON ai_sessions (case_id, created_at DESC);
CREATE INDEX ai_sessions_assessment_idx ON ai_sessions (assessment_id);
CREATE INDEX feedback_user_created_idx ON feedback (user_id, created_at DESC);
CREATE INDEX feedback_ai_session_idx ON feedback (ai_session_id);
CREATE INDEX feedback_assessment_idx ON feedback (assessment_id);
CREATE INDEX saved_items_user_created_idx ON saved_items (user_id, created_at DESC);
CREATE UNIQUE INDEX saved_items_user_case_unique ON saved_items (user_id, case_id)
  WHERE case_id IS NOT NULL;
CREATE UNIQUE INDEX saved_items_user_content_page_unique ON saved_items (user_id, content_page_id)
  WHERE content_page_id IS NOT NULL;
CREATE INDEX saved_items_case_idx ON saved_items (case_id);
CREATE INDEX saved_items_content_page_idx ON saved_items (content_page_id);
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX consent_records_user_created_idx ON consent_records (user_id, recorded_at DESC);
CREATE INDEX audit_logs_actor_created_idx ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX content_pages_status_locale_idx ON content_pages (status, locale, slug);

CREATE FUNCTION set_updated_at_utc() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'profiles', 'verifications', 'cases', 'case_versions',
    'assessments', 'ai_sessions', 'feedback', 'saved_items', 'notifications',
    'consent_records', 'audit_logs', 'content_pages'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc()',
      table_name || '_set_updated_at',
      table_name
    );
  END LOOP;
END;
$$;
