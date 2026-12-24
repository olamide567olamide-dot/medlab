ALTER TABLE profiles
  ADD COLUMN data_region text NOT NULL DEFAULT 'global'
    CHECK (data_region IN ('global', 'eu', 'uk', 'us', 'ca', 'ng', 'za', 'other'));

ALTER TABLE users
  ADD COLUMN deletion_requested_at timestamptz;

CREATE INDEX users_deletion_requested_idx
  ON users (deletion_requested_at)
  WHERE deletion_requested_at IS NOT NULL;

ALTER TABLE cases
  ADD COLUMN case_data_ciphertext text,
  ADD COLUMN case_data_iv text,
  ADD COLUMN case_data_tag text;

ALTER TABLE case_versions
  ADD COLUMN case_data_ciphertext text,
  ADD COLUMN case_data_iv text,
  ADD COLUMN case_data_tag text;

ALTER TABLE ai_sessions
  ADD COLUMN sensitive_data_ciphertext text,
  ADD COLUMN sensitive_data_iv text,
  ADD COLUMN sensitive_data_tag text,
  ADD COLUMN anonymized_at timestamptz;

ALTER TABLE cases
  ADD CONSTRAINT cases_encrypted_payload_state
  CHECK (num_nonnulls(case_data_ciphertext, case_data_iv, case_data_tag) IN (0, 3));

ALTER TABLE case_versions
  ADD CONSTRAINT case_versions_encrypted_payload_state
  CHECK (num_nonnulls(case_data_ciphertext, case_data_iv, case_data_tag) IN (0, 3));

ALTER TABLE ai_sessions
  ADD CONSTRAINT ai_sessions_encrypted_payload_state
  CHECK (num_nonnulls(sensitive_data_ciphertext, sensitive_data_iv, sensitive_data_tag) IN (0, 3));

CREATE INDEX ai_sessions_retention_idx
  ON ai_sessions (created_at)
  WHERE anonymized_at IS NULL;

CREATE INDEX cases_draft_retention_idx
  ON cases (updated_at)
  WHERE status = 'draft' AND is_public = false;
