const mentionPattern = /(^|\s)@([a-z0-9._-]+)/gi;

class PgCommunityRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async listSpaces() {
    const result = await this.pool.query(
      `SELECT s.*, EXISTS (
         SELECT 1 FROM verification_requests v
         WHERE v.user_id = s.created_by AND v.status = 'approved'
       ) AS creator_verified
       FROM community_spaces s WHERE s.status = 'active'
       ORDER BY s.discipline, s.topic`
    );
    return { spaces: result.rows };
  }

  async listPosts(spaceId) {
    const result = await this.pool.query(
      `SELECT p.*, u.display_name AS author_name,
              EXISTS (
                SELECT 1 FROM verification_requests v
                WHERE v.user_id = p.author_id AND v.status = 'approved'
              ) AS verified_professional
       FROM community_posts p JOIN users u ON u.id = p.author_id
       WHERE p.space_id = $1 AND p.status = 'published'
       ORDER BY p.created_at DESC`,
      [spaceId]
    );
    return { posts: result.rows };
  }

  async createPost(spaceId, authorId, data) {
    const result = await this.pool.query(
      `INSERT INTO community_posts (space_id, author_id, title, body)
       SELECT id, $2, $3, $4 FROM community_spaces
       WHERE id = $1 AND status = 'active' RETURNING *`,
      [spaceId, authorId, data.title, data.body]
    );
    return result.rows[0] || null;
  }

  async listComments(postId) {
    const result = await this.pool.query(
      `SELECT c.*, u.display_name AS author_name
       FROM community_comments c JOIN users u ON u.id = c.author_id
       WHERE c.post_id = $1 AND c.status = 'published'
       ORDER BY c.created_at`,
      [postId]
    );
    return { comments: result.rows };
  }

  async createComment(postId, authorId, data) {
    const result = await this.pool.query(
      `INSERT INTO community_comments (post_id, author_id, parent_id, body)
       SELECT p.id, $2, $3, $4 FROM community_posts p
       WHERE p.id = $1 AND p.status = 'published' RETURNING *`,
      [postId, authorId, data.parentId || null, data.body]
    );
    return result.rows[0] || null;
  }

  async notifyReplyAndMentions({ postId, commentId, authorId, body, emailService }) {
    const post = await this.pool.query(
      `SELECT p.author_id, u.email, u.display_name
       FROM community_posts p JOIN users u ON u.id = p.author_id
       WHERE p.id = $1`,
      [postId]
    );
    const recipients = new Map();
    if (post.rows[0] && post.rows[0].author_id !== authorId) {
      recipients.set(post.rows[0].author_id, post.rows[0]);
    }
    const handles = [...new Set([...body.matchAll(mentionPattern)].map((match) => match[2].toLowerCase()))];
    if (handles.length) {
      const mentioned = await this.pool.query(
        `SELECT id, email, display_name FROM users
         WHERE lower(replace(replace(display_name, ' ', '.'), '-', '.')) = ANY($1::text[])`,
        [handles]
      );
      mentioned.rows.forEach((user) => recipients.set(user.id, user));
    }
    for (const [userId, user] of recipients) {
      await this.pool.query(
        `INSERT INTO notifications (user_id, notification_type, title, body, payload)
         VALUES ($1, 'community_reply', 'New community reply', $2, $3::jsonb)`,
        [userId, 'A reply or mention was posted in a community discussion.',
          JSON.stringify({ postId, commentId })]
      );
      if (emailService?.sendCommunityNotification) {
        await emailService.sendCommunityNotification(user.email, user.display_name, 'New community reply');
      }
    }
  }

  async reactPost(postId, userId, reaction) {
    const result = await this.pool.query(
      `INSERT INTO community_reactions (post_id, user_id, reaction)
       SELECT id, $2, $3 FROM community_posts WHERE id = $1 AND status = 'published'
       ON CONFLICT DO NOTHING RETURNING *`,
      [postId, userId, reaction]
    );
    return result.rows[0] || null;
  }

  async followSpace(spaceId, userId) {
    const result = await this.pool.query(
      `INSERT INTO community_follows (space_id, user_id)
       SELECT id, $2 FROM community_spaces WHERE id = $1 AND status = 'active'
       ON CONFLICT DO NOTHING RETURNING *`,
      [spaceId, userId]
    );
    return result.rows[0] || null;
  }

  async followPost(postId, userId) {
    const result = await this.pool.query(
      `INSERT INTO community_follows (post_id, user_id)
       SELECT id, $2 FROM community_posts WHERE id = $1 AND status = 'published'
       ON CONFLICT DO NOTHING RETURNING *`,
      [postId, userId]
    );
    return result.rows[0] || null;
  }

  async createContribution(roomId, userId, data) {
    const member = await this.pool.query(
      `SELECT 1 FROM community_case_room_members
       WHERE room_id = $1 AND user_id = $2 AND status = 'accepted'`,
      [roomId, userId]
    );
    if (!member.rows.length) return null;
    const result = await this.pool.query(
      `INSERT INTO community_case_contributions (room_id, user_id, discipline, body)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [roomId, userId, data.discipline, data.body]
    );
    return result.rows[0];
  }

  async createReport(reporterId, data) {
    const targets = [data.postId, data.commentId, data.contributionId].filter(Boolean);
    if (targets.length !== 1) return null;
    const result = await this.pool.query(
      `INSERT INTO community_reports (
         reporter_id, post_id, comment_id, contribution_id, reason
       ) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [reporterId, data.postId || null, data.commentId || null, data.contributionId || null, data.reason]
    );
    return result.rows[0];
  }

  async moderate(moderatorId, data) {
    const result = await this.pool.query(
      `INSERT INTO community_moderation_actions (
         moderator_id, user_id, action, reason, post_id, comment_id, contribution_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [moderatorId, data.userId, data.action, data.reason,
        data.postId || null, data.commentId || null, data.contributionId || null]
    );
    if (data.action === 'hide') {
      if (data.postId) await this.pool.query("UPDATE community_posts SET status = 'hidden' WHERE id = $1", [data.postId]);
      if (data.commentId) await this.pool.query("UPDATE community_comments SET status = 'hidden' WHERE id = $1", [data.commentId]);
      if (data.contributionId) await this.pool.query("UPDATE community_case_contributions SET status = 'hidden' WHERE id = $1", [data.contributionId]);
    }
    return result.rows[0];
  }

  async createAppeal(userId, data) {
    const action = await this.pool.query(
      'SELECT id FROM community_moderation_actions WHERE id = $1 AND user_id = $2',
      [data.actionId, userId]
    );
    if (!action.rows.length) return null;
    const result = await this.pool.query(
      `INSERT INTO community_appeals (action_id, user_id, explanation)
       VALUES ($1, $2, $3) RETURNING *`,
      [data.actionId, userId, data.explanation]
    );
    return result.rows[0];
  }

  async reviewAppeal(appealId, reviewerId, status) {
    const result = await this.pool.query(
      `UPDATE community_appeals SET status = $2, reviewed_by = $3
       WHERE id = $1 RETURNING *`,
      [appealId, status, reviewerId]
    );
    return result.rows[0] || null;
  }
}

module.exports = { PgCommunityRepository };
