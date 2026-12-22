ALTER TABLE cases
  ADD COLUMN case_data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(case_data) = 'object');

ALTER TABLE case_versions
  ADD COLUMN case_data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(case_data) = 'object');
