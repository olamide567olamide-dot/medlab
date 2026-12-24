CREATE TABLE learning_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discipline text NOT NULL CHECK (discipline IN (
    'medicine and surgery', 'nursing', 'medical laboratory science',
    'public health', 'pharmacy'
  )),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  difficulty text NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE learning_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES learning_tracks(id) ON DELETE CASCADE,
  title text NOT NULL,
  difficulty text NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  scenario jsonb NOT NULL DEFAULT '{}'::jsonb,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  expert_reasoning jsonb NOT NULL DEFAULT '{}'::jsonb,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES learning_tracks(id) ON DELETE CASCADE,
  prompt text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_option text NOT NULL,
  explanation text NOT NULL DEFAULT '',
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  difficulty text NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE learning_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id uuid NOT NULL REFERENCES learning_tracks(id) ON DELETE CASCADE,
  learning_case_id uuid REFERENCES learning_cases(id) ON DELETE SET NULL,
  attempt_type text NOT NULL CHECK (attempt_type IN ('case', 'quiz')),
  responses jsonb NOT NULL DEFAULT '{}'::jsonb,
  score numeric(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  feedback jsonb NOT NULL DEFAULT '{}'::jsonb,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE learning_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id uuid NOT NULL REFERENCES learning_tracks(id) ON DELETE CASCADE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  accreditation_id text,
  template_version text NOT NULL DEFAULT 'v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learning_certificates_user_track_unique UNIQUE (user_id, track_id)
);

CREATE INDEX learning_tracks_discipline_status_idx ON learning_tracks (discipline, status);
CREATE INDEX learning_cases_track_status_idx ON learning_cases (track_id, status);
CREATE INDEX quiz_questions_track_status_idx ON quiz_questions (track_id, status);
CREATE INDEX learning_attempts_user_created_idx ON learning_attempts (user_id, created_at DESC);
CREATE INDEX learning_attempts_track_idx ON learning_attempts (track_id);
CREATE INDEX learning_certificates_user_idx ON learning_certificates (user_id);

CREATE TRIGGER learning_tracks_set_updated_at BEFORE UPDATE ON learning_tracks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER learning_cases_set_updated_at BEFORE UPDATE ON learning_cases
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER quiz_questions_set_updated_at BEFORE UPDATE ON quiz_questions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER learning_attempts_set_updated_at BEFORE UPDATE ON learning_attempts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER learning_certificates_set_updated_at BEFORE UPDATE ON learning_certificates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
