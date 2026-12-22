ALTER TABLE consent_records
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE consent_records
  ADD COLUMN anonymous_subject_id uuid;

ALTER TABLE consent_records
  ADD CONSTRAINT consent_records_subject_check
  CHECK (num_nonnulls(user_id, anonymous_subject_id) = 1);

CREATE INDEX consent_records_anonymous_created_idx
  ON consent_records (anonymous_subject_id, recorded_at DESC)
  WHERE anonymous_subject_id IS NOT NULL;
