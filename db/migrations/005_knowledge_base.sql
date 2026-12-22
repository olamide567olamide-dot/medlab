CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE knowledge_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL UNIQUE,
  external_id text,
  category text NOT NULL CHECK (category IN (
    'conditions', 'symptoms', 'lab_tests', 'medicines', 'guidelines',
    'nursing_content', 'public_health_content'
  )),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  disciplines text[] NOT NULL DEFAULT ARRAY[]::text[],
  country_regions text[] NOT NULL DEFAULT ARRAY[]::text[],
  locale text NOT NULL DEFAULT 'en',
  source text,
  source_url text CHECK (source_url IS NULL OR source_url ~ '^https://'),
  license text,
  version text,
  date_retrieved date,
  evidence_level text,
  reviewer text,
  reviewed_at timestamptz,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'review', 'published', 'archived')),
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE conditions (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE symptoms (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE lab_tests (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE medicines (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE guidelines (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE nursing_content (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public_health_content (
  record_id uuid PRIMARY KEY REFERENCES knowledge_records(id) ON DELETE CASCADE,
  name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE knowledge_passages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES knowledge_records(id) ON DELETE CASCADE,
  passage_index integer NOT NULL CHECK (passage_index >= 0),
  passage_text text NOT NULL,
  search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple'::regconfig, passage_text)
  ) STORED,
  embedding vector,
  embedding_model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_passages_record_index_unique UNIQUE (record_id, passage_index)
);

CREATE INDEX knowledge_records_status_category_idx
  ON knowledge_records (status, category);
CREATE INDEX knowledge_records_disciplines_idx
  ON knowledge_records USING gin (disciplines);
CREATE INDEX knowledge_records_country_regions_idx
  ON knowledge_records USING gin (country_regions);
CREATE INDEX knowledge_passages_search_vector_idx
  ON knowledge_passages USING gin (search_vector);
CREATE INDEX knowledge_passages_embedding_idx
  ON knowledge_passages USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL;

CREATE TRIGGER knowledge_records_set_updated_at
  BEFORE UPDATE ON knowledge_records
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER conditions_set_updated_at
  BEFORE UPDATE ON conditions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER symptoms_set_updated_at
  BEFORE UPDATE ON symptoms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER lab_tests_set_updated_at
  BEFORE UPDATE ON lab_tests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER medicines_set_updated_at
  BEFORE UPDATE ON medicines
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER guidelines_set_updated_at
  BEFORE UPDATE ON guidelines
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER nursing_content_set_updated_at
  BEFORE UPDATE ON nursing_content
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER public_health_content_set_updated_at
  BEFORE UPDATE ON public_health_content
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER knowledge_passages_set_updated_at
  BEFORE UPDATE ON knowledge_passages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
