CREATE TABLE ai_quality_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ai_session_id uuid NOT NULL UNIQUE REFERENCES ai_sessions(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'reviewed')),
  corrected_answer jsonb,
  review_note text,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_quality_reviews_status_idx
  ON ai_quality_reviews(status, updated_at DESC);
CREATE TRIGGER ai_quality_reviews_set_updated_at
  BEFORE UPDATE ON ai_quality_reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
