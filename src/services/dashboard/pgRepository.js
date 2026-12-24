const { decryptSecret } = require('../auth/crypto');

class PgDashboardRepository {
  constructor(pool, encryptionKey) {
    this.pool = pool;
    this.encryptionKey = encryptionKey;
  }

  casesForDisplay(rows) {
    return rows.map((row) => {
      const result = { ...row };
      if (row.case_data_ciphertext) {
        const caseData = JSON.parse(decryptSecret({
          ciphertext: row.case_data_ciphertext,
          iv: row.case_data_iv,
          tag: row.case_data_tag
        }, this.encryptionKey));
        result.title = caseData.title;
      }
      delete result.case_data_ciphertext;
      delete result.case_data_iv;
      delete result.case_data_tag;
      return result;
    });
  }

  async overview(userId) {
    const [profile, recentCases, savedCases, assessments, notifications] = await Promise.all([
      this.pool.query(
        `SELECT u.id, u.display_name AS name, u.email, u.role, u.email_verified_at,
                p.discipline, p.level, p.country, p.institution, p.language, p.units
         FROM users u LEFT JOIN profiles p ON p.user_id = u.id
         WHERE u.id = $1`,
        [userId]
      ),
      this.pool.query(
        `SELECT id, title, discipline, updated_at,
                case_data_ciphertext, case_data_iv, case_data_tag
         FROM cases WHERE created_by = $1
         ORDER BY updated_at DESC LIMIT 5`,
        [userId]
      ),
      this.pool.query(
        `SELECT c.id, c.title, c.discipline, c.updated_at,
                c.case_data_ciphertext, c.case_data_iv, c.case_data_tag
         FROM saved_items s JOIN cases c ON c.id = s.case_id
         WHERE s.user_id = $1
         ORDER BY s.updated_at DESC LIMIT 5`,
        [userId]
      ),
      this.pool.query(
        `SELECT score, status, completed_at
         FROM assessments
         WHERE user_id = $1
         ORDER BY COALESCE(completed_at, updated_at) DESC`,
        [userId]
      ),
      this.pool.query(
        `SELECT id, notification_type, title, body, payload, read_at, created_at
         FROM notifications WHERE user_id = $1
         ORDER BY created_at DESC LIMIT 10`,
        [userId]
      )
    ]);

    const caseCount = recentCases.rowCount + savedCases.rowCount;
    if (caseCount > 0) {
      await this.pool.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, metadata)
         VALUES ($1, 'sensitive_data_access', 'case_dashboard',
                 jsonb_build_object('caseCount', $2::int))`,
        [userId, caseCount]
      );
    }

    const profileRow = profile.rows[0] || null;
    const completed = assessments.rows.filter((row) =>
      row.completed_at || ['submitted', 'reviewed'].includes(row.status));
    const scoreRows = assessments.rows.filter((row) => row.score !== null);
    const completionDates = [...new Set(completed
      .map((row) => row.completed_at && new Date(row.completed_at).toISOString().slice(0, 10))
      .filter(Boolean))].sort();
    let streak = 0;
    const cursor = new Date();
    cursor.setUTCHours(0, 0, 0, 0);
    const today = cursor.toISOString().slice(0, 10);
    if (!completionDates.includes(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
    for (;;) {
      const key = cursor.toISOString().slice(0, 10);
      if (!completionDates.includes(key)) break;
      streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }

    const completenessFields = profileRow ? [
      profileRow.name,
      profileRow.discipline,
      profileRow.level,
      profileRow.country,
      profileRow.institution,
      profileRow.language
    ] : [];
    const filled = completenessFields.filter((value) => value !== null && String(value).trim() !== '').length;
    const missing = [];
    if (!profileRow?.name) missing.push('name');
    if (!profileRow?.discipline) missing.push('discipline');
    if (!profileRow?.level) missing.push('level');
    if (!profileRow?.country) missing.push('country');
    if (!profileRow?.institution) missing.push('institution');

    return {
      profile: profileRow,
      profileCompleteness: {
        percent: Math.round((filled / completenessFields.length) * 100),
        missing
      },
      recentCases: this.casesForDisplay(recentCases.rows),
      savedCases: this.casesForDisplay(savedCases.rows),
      progress: {
        casesCompleted: completed.length,
        quizScores: scoreRows.map((row) => Number(row.score)).slice(0, 10),
        streak
      },
      notifications: notifications.rows
    };
  }

  async cases(userId) {
    const [recent, saved] = await Promise.all([
      this.pool.query(
        `SELECT id, title, discipline, updated_at,
                case_data_ciphertext, case_data_iv, case_data_tag FROM cases
         WHERE created_by = $1 ORDER BY updated_at DESC LIMIT 20`,
        [userId]
      ),
      this.pool.query(
        `SELECT c.id, c.title, c.discipline, c.updated_at,
                c.case_data_ciphertext, c.case_data_iv, c.case_data_tag
         FROM saved_items s JOIN cases c ON c.id = s.case_id
         WHERE s.user_id = $1 ORDER BY s.updated_at DESC LIMIT 20`,
        [userId]
      )
    ]);
    if (recent.rowCount + saved.rowCount > 0) {
      await this.pool.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, metadata)
         VALUES ($1, 'sensitive_data_access', 'case_dashboard',
                 jsonb_build_object('caseCount', $2::int))`,
        [userId, recent.rowCount + saved.rowCount]
      );
    }
    return {
      recent: this.casesForDisplay(recent.rows),
      saved: this.casesForDisplay(saved.rows)
    };
  }

  async notifications(userId) {
    const result = await this.pool.query(
      `SELECT id, notification_type, title, body, payload, read_at, created_at
       FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId]
    );
    return { notifications: result.rows };
  }
}

module.exports = { PgDashboardRepository };
