CREATE TABLE community_spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discipline text NOT NULL,
  topic text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_spaces_unique UNIQUE (discipline, topic)
);

CREATE TABLE community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES community_spaces(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'hidden', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES community_comments(id) ON DELETE CASCADE,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'hidden', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_reactions (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id uuid REFERENCES community_posts(id) ON DELETE CASCADE,
  comment_id uuid REFERENCES community_comments(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('helpful', 'insightful', 'support')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_reaction_target CHECK (
    (post_id IS NOT NULL AND comment_id IS NULL)
    OR (post_id IS NULL AND comment_id IS NOT NULL)
  ),
  UNIQUE (user_id, post_id, comment_id, reaction)
);

CREATE TABLE community_follows (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  space_id uuid REFERENCES community_spaces(id) ON DELETE CASCADE,
  post_id uuid REFERENCES community_posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_follow_target CHECK (
    (space_id IS NOT NULL AND post_id IS NULL)
    OR (space_id IS NULL AND post_id IS NOT NULL)
  ),
  UNIQUE (user_id, space_id, post_id)
);

CREATE TABLE community_case_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES community_spaces(id) ON DELETE CASCADE,
  case_id uuid REFERENCES cases(id) ON DELETE SET NULL,
  title text NOT NULL,
  deidentified_case jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'closed')),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_case_room_members (
  room_id uuid NOT NULL REFERENCES community_case_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  discipline text NOT NULL,
  role_perspective text NOT NULL DEFAULT '',
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'accepted', 'removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE community_case_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES community_case_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  discipline text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'hidden', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id uuid REFERENCES community_posts(id) ON DELETE SET NULL,
  comment_id uuid REFERENCES community_comments(id) ON DELETE SET NULL,
  contribution_id uuid REFERENCES community_case_contributions(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'reviewed', 'actioned', 'dismissed')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moderator_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('hide', 'warn', 'ban')),
  reason text NOT NULL,
  post_id uuid REFERENCES community_posts(id) ON DELETE SET NULL,
  comment_id uuid REFERENCES community_comments(id) ON DELETE SET NULL,
  contribution_id uuid REFERENCES community_case_contributions(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action_id uuid NOT NULL REFERENCES community_moderation_actions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  explanation text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX community_posts_space_created_idx ON community_posts (space_id, created_at DESC);
CREATE INDEX community_comments_post_created_idx ON community_comments (post_id, created_at DESC);
CREATE INDEX community_case_rooms_space_idx ON community_case_rooms (space_id);
CREATE INDEX community_reports_status_idx ON community_reports (status, created_at DESC);
CREATE INDEX community_moderation_user_active_idx ON community_moderation_actions (user_id, active);

CREATE TRIGGER community_spaces_set_updated_at BEFORE UPDATE ON community_spaces
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_posts_set_updated_at BEFORE UPDATE ON community_posts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_comments_set_updated_at BEFORE UPDATE ON community_comments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_case_rooms_set_updated_at BEFORE UPDATE ON community_case_rooms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_case_contributions_set_updated_at BEFORE UPDATE ON community_case_contributions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_reports_set_updated_at BEFORE UPDATE ON community_reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_moderation_actions_set_updated_at BEFORE UPDATE ON community_moderation_actions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
CREATE TRIGGER community_appeals_set_updated_at BEFORE UPDATE ON community_appeals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_utc();
