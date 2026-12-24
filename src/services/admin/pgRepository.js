const { decryptSecret } = require('../auth/crypto');

function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || '25', 10) || 25));
  return { page, limit, offset: (page - 1) * limit };
}

class PgAdminRepository {
  constructor(pool, encryptionKey) {
    this.pool = pool;
    this.encryptionKey = encryptionKey;
  }

  async audit(actorId, action, entityType, entityId, metadata = {}) {
    await this.pool.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [actorId, action, entityType, entityId || null, JSON.stringify(metadata)]
    );
  }

  async users(query) {
    const { page, limit, offset } = pagination(query);
    const search = query.search ? `%${String(query.search).slice(0, 100)}%` : null;
    const [rows, count] = await Promise.all([
      this.pool.query(
        `SELECT u.id, u.display_name, u.email, u.role, u.account_status,
                p.discipline, p.country,
                EXISTS(SELECT 1 FROM verification_requests v
                       WHERE v.user_id=u.id AND v.status='approved') AS professional_verified
         FROM users u LEFT JOIN profiles p ON p.user_id=u.id
         WHERE ($1::text IS NULL OR u.email ILIKE $1
           OR u.display_name ILIKE $1 OR u.id::text ILIKE $1)
         ORDER BY u.created_at DESC LIMIT $2 OFFSET $3`,
        [search, limit, offset]
      ),
      this.pool.query(
        `SELECT count(*)::int AS count FROM users u
         LEFT JOIN profiles p ON p.user_id=u.id
         WHERE ($1::text IS NULL OR u.email ILIKE $1
           OR u.display_name ILIKE $1 OR u.id::text ILIKE $1)`,
        [search]
      )
    ]);
    return { items: rows.rows, page, limit, total: count.rows[0].count };
  }

  async verifications(query) {
    const { page, limit, offset } = pagination(query);
    const status = query.status || 'pending';
    const [rows, count] = await Promise.all([
      this.pool.query(
        `SELECT v.id, v.user_id, v.document_type, v.status, v.submitted_at,
                u.display_name, u.email
         FROM verification_requests v JOIN users u ON u.id=v.user_id
         WHERE v.status=$1 ORDER BY v.submitted_at DESC LIMIT $2 OFFSET $3`,
        [status, limit, offset]
      ),
      this.pool.query('SELECT count(*)::int AS count FROM verification_requests WHERE status=$1', [status])
    ]);
    return { items: rows.rows, page, limit, total: count.rows[0].count };
  }

  async reviewVerification(id, actorId, status, reason) {
    const result = await this.pool.query(
      `UPDATE verification_requests
       SET status=$2, decision_note=$3, reviewed_by=$4, reviewed_at=now()
       WHERE id=$1 AND status='pending' RETURNING *`,
      [id, status, reason, actorId]
    );
    return result.rows[0] || null;
  }

  async reports(query) {
    const { page, limit, offset } = pagination(query);
    const status = query.status || 'open';
    const [rows, count] = await Promise.all([
      this.pool.query(
        `SELECT r.*, u.display_name AS reporter_name
         FROM community_reports r JOIN users u ON u.id=r.reporter_id
         WHERE r.status=$1 ORDER BY r.created_at DESC LIMIT $2 OFFSET $3`,
        [status, limit, offset]
      ),
      this.pool.query('SELECT count(*)::int AS count FROM community_reports WHERE status=$1', [status])
    ]);
    return { items: rows.rows, page, limit, total: count.rows[0].count };
  }

  async updateReport(id, status, actorId) {
    const result = await this.pool.query(
      `UPDATE community_reports SET status=$2, reviewed_by=$3
       WHERE id=$1 RETURNING *`,
      [id, status, actorId]
    );
    return result.rows[0] || null;
  }

  async content(query) {
    const { page, limit, offset } = pagination(query);
    const kind = query.kind || 'pages';
    if (kind === 'cases') {
      const r = await this.pool.query(
        `SELECT id,title,difficulty,status,updated_at FROM learning_cases
         ORDER BY updated_at DESC LIMIT $1 OFFSET $2`, [limit, offset]);
      return { items: r.rows, page, limit };
    }
    const r = await this.pool.query(
      `SELECT id,slug,locale,title,status,updated_at FROM content_pages
       ORDER BY updated_at DESC LIMIT $1 OFFSET $2`, [limit, offset]);
    return { items: r.rows, page, limit };
  }

  async updateContent(kind, id, fields) {
    if (kind === 'cases') {
      const allowed = ['title', 'difficulty', 'status'];
      const entries = Object.entries(fields).filter(([key]) => allowed.includes(key));
      if (!entries.length) return null;
      const sets = entries.map(([key], index) => `${key}=$${index + 2}`).join(',');
      const r = await this.pool.query(
        `UPDATE learning_cases SET ${sets} WHERE id=$1 RETURNING *`,
        [id, ...entries.map(([, value]) => value)]
      );
      return r.rows[0] || null;
    }
    if (!['blog', 'faq', 'pages'].includes(kind)) return null;
    const allowed = ['title', 'content', 'status', 'locale', 'slug'];
    const entries = Object.entries(fields).filter(([key]) => allowed.includes(key));
    if (!entries.length) return null;
    const jsonKeys = new Set(['content']);
    const sets = entries.map(([key], index) =>
      `${key}=$${index + 2}${jsonKeys.has(key) ? '::jsonb' : ''}`).join(',');
    const r = await this.pool.query(
      `UPDATE content_pages SET ${sets} WHERE id=$1 RETURNING *`,
      [id, ...entries.map(([key, value]) => jsonKeys.has(key) ? JSON.stringify(value) : value)]
    );
    return r.rows[0] || null;
  }

  async aiSessions(query) {
    const { page, limit, offset } = pagination(query);
    const thumbsDown = query.thumbsDown === 'true';
    const r = await this.pool.query(
      `SELECT a.*, q.status AS review_status, q.corrected_answer,
              COALESCE(bool_or(f.rating=1), false) AS thumbs_down
       FROM ai_sessions a
       LEFT JOIN feedback f ON f.ai_session_id=a.id
       LEFT JOIN ai_quality_reviews q ON q.ai_session_id=a.id
       GROUP BY a.id,q.status,q.corrected_answer
       HAVING NOT $1::boolean OR COALESCE(bool_or(f.rating=1), false)
       ORDER BY a.created_at DESC LIMIT $2 OFFSET $3`,
      [thumbsDown, limit, offset]
    );
    const items = r.rows.map((row) => {
      if (!row.sensitive_data_ciphertext) return row;
      const sensitive = JSON.parse(decryptSecret({
        ciphertext: row.sensitive_data_ciphertext,
        iv: row.sensitive_data_iv,
        tag: row.sensitive_data_tag
      }, this.encryptionKey));
      return {
        ...row,
        question: sensitive.question,
        structured_answer: sensitive.structuredAnswer
      };
    });
    return { items, page, limit };
  }

  async reviewAiSession(sessionId, actorId, correctedAnswer, note) {
    const r = await this.pool.query(
      `INSERT INTO ai_quality_reviews (
         ai_session_id,status,corrected_answer,review_note,reviewed_by,reviewed_at
       ) VALUES ($1,'reviewed',$2::jsonb,$3,$4,now())
       ON CONFLICT (ai_session_id) DO UPDATE SET
         status='reviewed',corrected_answer=EXCLUDED.corrected_answer,
         review_note=EXCLUDED.review_note,reviewed_by=EXCLUDED.reviewed_by,
         reviewed_at=now() RETURNING *`,
      [sessionId, JSON.stringify(correctedAnswer), note, actorId]
    );
    return r.rows[0] || null;
  }

  async knowledgeQueue(query) {
    const { page, limit, offset } = pagination(query);
    const r = await this.pool.query(
      `SELECT id,category,title,status,source,source_url,reviewed_at
       FROM knowledge_records
       WHERE source IS NULL OR btrim(source)=''
          OR source_url IS NULL
          OR reviewed_at IS NULL
          OR reviewed_at < now()-interval '1 year'
       ORDER BY COALESCE(reviewed_at, timestamptz '1970-01-01') ASC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return { items: r.rows, page, limit };
  }

  async analytics() {
    const [disciplines, countries, cases, ai, errors] = await Promise.all([
      this.pool.query(`SELECT discipline,count(*)::int AS count FROM profiles GROUP BY discipline ORDER BY count DESC`),
      this.pool.query(`SELECT country,count(*)::int AS count FROM profiles WHERE country IS NOT NULL GROUP BY country ORDER BY count DESC`),
      this.pool.query(`SELECT count(*)::int AS count FROM cases`),
      this.pool.query(`SELECT count(*)::int AS count FROM ai_sessions`),
      this.pool.query(`SELECT count(*) FILTER (WHERE action='http_error')::int AS errors,
                              count(*)::int AS total FROM audit_logs`)
    ]);
    return {
      usersByDiscipline: disciplines.rows,
      usersByCountry: countries.rows,
      cases: cases.rows[0].count,
      aiUsage: ai.rows[0].count,
      errorRate: errors.rows[0].total ? errors.rows[0].errors / errors.rows[0].total : 0
    };
  }

  async auditLogs(query) {
    const { page, limit, offset } = pagination(query);
    const r = await this.pool.query(
      `SELECT l.*,u.display_name AS actor_name
       FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_user_id
       ORDER BY l.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return { items: r.rows, page, limit };
  }

  async export(kind, query) {
    const methods = {
      users: () => this.users(query),
      verifications: () => this.verifications(query),
      reports: () => this.reports(query),
      ai: () => this.aiSessions(query),
      knowledge: () => this.knowledgeQueue(query),
      audit: () => this.auditLogs(query)
    };
    if (!methods[kind]) return null;
    const result = await methods[kind]();
    return result.items;
  }
}

module.exports = { PgAdminRepository, pagination };

