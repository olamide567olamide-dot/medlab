const { decryptSecret } = require('../auth/crypto');

const retentionDays = (name, fallback) => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1 || value > 3650) {
    throw new Error(`${name} must be an integer between 1 and 3650.`);
  }
  return value;
};

function decryptJson(row, prefix, key) {
  if (!row[`${prefix}_ciphertext`]) return null;
  return JSON.parse(decryptSecret({
    ciphertext: row[`${prefix}_ciphertext`],
    iv: row[`${prefix}_iv`],
    tag: row[`${prefix}_tag`]
  }, key));
}

class PgPrivacyRepository {
  constructor(pool, encryptionKey) {
    this.pool = pool;
    this.encryptionKey = encryptionKey;
  }

  async preferences(userId) {
    const result = await this.pool.query(
      `SELECT DISTINCT ON (consent_type) consent_type, granted, policy_version, recorded_at
       FROM consent_records
       WHERE user_id = $1 AND withdrawn_at IS NULL
       ORDER BY consent_type, recorded_at DESC`,
      [userId]
    );
    const preferences = { analytics: false, functional: false };
    for (const record of result.rows) {
      if (record.consent_type === 'analytics_cookies') {
        preferences.analytics = record.granted;
        preferences.hasConsent = true;
      }
      if (record.consent_type === 'functional_cookies') {
        preferences.functional = record.granted;
        preferences.hasConsent = true;
      }
    }
    preferences.hasConsent = Boolean(preferences.hasConsent);
    return preferences;
  }

  async exportUserData(userId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const userResult = await client.query(
        `SELECT id, display_name AS name, email, role, account_status,
                email_verified_at, created_at, updated_at, deletion_requested_at
         FROM users WHERE id = $1`,
        [userId]
      );
      if (!userResult.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }

      const profile = await client.query(
        `SELECT discipline, level, country, institution, language, units, region,
                data_region, created_at, updated_at
         FROM profiles WHERE user_id = $1`,
        [userId]
      );
      const consents = await client.query(
        `SELECT consent_type, policy_version, granted, recorded_at, withdrawn_at
         FROM consent_records WHERE user_id = $1 ORDER BY recorded_at`,
        [userId]
      );
      const cases = await client.query(
        `SELECT id, status, case_data, case_data_ciphertext, case_data_iv,
                case_data_tag, created_at, updated_at
         FROM cases WHERE created_by = $1 AND is_public = false
         ORDER BY created_at`,
        [userId]
      );
      const caseVersions = await client.query(
        `SELECT v.id, v.case_id, v.version, v.change_note, v.case_data,
                v.case_data_ciphertext, v.case_data_iv, v.case_data_tag,
                v.created_at, v.updated_at
         FROM case_versions v
         JOIN cases c ON c.id = v.case_id
         WHERE c.created_by = $1 AND c.is_public = false
         ORDER BY v.case_id, v.version`,
        [userId]
      );
      const aiSessions = await client.query(
        `SELECT id, case_id, question, structured_answer, model_name, model_version,
                sources_used, latency_ms, sensitive_data_ciphertext,
                sensitive_data_iv, sensitive_data_tag, anonymized_at, created_at
         FROM ai_sessions WHERE user_id = $1 ORDER BY created_at`,
        [userId]
      );
      const verificationRequests = await client.query(
        `SELECT id, document_type, identifier_ciphertext, identifier_iv,
                identifier_tag, status, decision_note, submitted_at, reviewed_at
         FROM verification_requests WHERE user_id = $1 ORDER BY submitted_at`,
        [userId]
      );

      const userTables = [
        ['assessments', 'SELECT id, case_id, case_version_id, response, score, status, completed_at, created_at, updated_at FROM assessments WHERE user_id = $1 ORDER BY created_at'],
        ['feedback', 'SELECT id, ai_session_id, assessment_id, rating, feedback_text, category, created_at, updated_at FROM feedback WHERE user_id = $1 ORDER BY created_at'],
        ['savedItems', 'SELECT id, case_id, content_page_id, created_at FROM saved_items WHERE user_id = $1 ORDER BY created_at'],
        ['notifications', 'SELECT id, notification_type, title, body, payload, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at'],
        ['learningAttempts', 'SELECT id, track_id, learning_case_id, attempt_type, responses, score, feedback, completed_at, created_at FROM learning_attempts WHERE user_id = $1 ORDER BY created_at'],
        ['learningCertificates', 'SELECT id, track_id, issued_at, accreditation_id, template_version, created_at FROM learning_certificates WHERE user_id = $1 ORDER BY created_at'],
        ['communityPosts', 'SELECT id, space_id, title, body, status, created_at, updated_at FROM community_posts WHERE author_id = $1 ORDER BY created_at'],
        ['communityComments', 'SELECT id, post_id, parent_id, body, status, created_at, updated_at FROM community_comments WHERE author_id = $1 ORDER BY created_at'],
        ['communityContributions', 'SELECT id, room_id, discipline, body, status, created_at, updated_at FROM community_case_contributions WHERE user_id = $1 ORDER BY created_at'],
        ['communityRoomMemberships', 'SELECT room_id, discipline, role_perspective, invited_by, status, created_at FROM community_case_room_members WHERE user_id = $1 ORDER BY created_at'],
        ['communityRoomsCreated', 'SELECT id, space_id, case_id, title, deidentified_case, status, created_at, updated_at FROM community_case_rooms WHERE created_by = $1 ORDER BY created_at'],
        ['communityReactions', 'SELECT post_id, comment_id, reaction, created_at FROM community_reactions WHERE user_id = $1 ORDER BY created_at'],
        ['communityFollows', 'SELECT space_id, post_id, created_at FROM community_follows WHERE user_id = $1 ORDER BY created_at'],
        ['communityReports', 'SELECT id, post_id, comment_id, contribution_id, reason, status, created_at, updated_at FROM community_reports WHERE reporter_id = $1 ORDER BY created_at'],
        ['communityAppeals', 'SELECT id, action_id, explanation, status, created_at, updated_at FROM community_appeals WHERE user_id = $1 ORDER BY created_at'],
        ['moderationActionsPerformed', 'SELECT id, user_id, action, reason, post_id, comment_id, contribution_id, active, created_at, expires_at FROM community_moderation_actions WHERE moderator_id = $1 ORDER BY created_at'],
        ['moderationActionsReceived', 'SELECT id, moderator_id, action, reason, post_id, comment_id, contribution_id, active, created_at, expires_at FROM community_moderation_actions WHERE user_id = $1 ORDER BY created_at'],
        ['sensitiveDataAccessLog', 'SELECT action, entity_type, entity_id, metadata, created_at FROM audit_logs WHERE actor_user_id = $1 AND action = $2 ORDER BY created_at'],
      ];
      const result = {
        exportedAt: new Date().toISOString(),
        user: userResult.rows[0],
        profile: profile.rows[0] || null,
        consentRecords: consents.rows,
        cases: cases.rows.map((row) => ({
          id: row.id,
          status: row.status,
          data: decryptJson(row, 'case_data', this.encryptionKey) || row.case_data,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        })),
        caseVersions: caseVersions.rows.map((row) => ({
          id: row.id,
          caseId: row.case_id,
          version: row.version,
          changeNote: row.change_note,
          data: decryptJson(row, 'case_data', this.encryptionKey) || row.case_data,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        })),
        aiSessions: aiSessions.rows.map((row) => {
          const privateData = decryptJson(row, 'sensitive_data', this.encryptionKey);
          return {
            id: row.id,
            caseId: row.case_id,
            question: privateData?.question ?? row.question,
            structuredAnswer: privateData?.structuredAnswer ?? row.structured_answer,
            modelName: row.model_name,
            modelVersion: row.model_version,
            sourcesUsed: row.sources_used,
            latencyMs: row.latency_ms,
            anonymizedAt: row.anonymized_at,
            createdAt: row.created_at
          };
        }),
        verificationRequests: verificationRequests.rows.map((row) => ({
          id: row.id,
          documentType: row.document_type,
          identifier: decryptSecret({
            ciphertext: row.identifier_ciphertext,
            iv: row.identifier_iv,
            tag: row.identifier_tag
          }, this.encryptionKey),
          status: row.status,
          decisionNote: row.decision_note,
          submittedAt: row.submitted_at,
          reviewedAt: row.reviewed_at
        }))
      };
      for (const [key, sql] of userTables) {
        const values = key === 'sensitiveDataAccessLog' ? [userId, 'sensitive_data_access'] : [userId];
        const rows = await client.query(sql, values);
        result[key] = rows.rows;
      }

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'user_data_exported', 'user', $1, '{"dataset":"account"}'::jsonb)`,
        [userId]
      );
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async requestDeletion(userId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE users
         SET deletion_requested_at = COALESCE(deletion_requested_at, now())
         WHERE id = $1
         RETURNING deletion_requested_at,
                   deletion_requested_at + interval '30 days' AS scheduled_for`,
        [userId]
      );
      if (!result.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'account_deletion_requested', 'user', $1, '{"graceDays":30}'::jsonb)`,
        [userId]
      );
      await client.query('COMMIT');
      return {
        requestedAt: result.rows[0].deletion_requested_at,
        scheduledFor: result.rows[0].scheduled_for
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async cancelDeletion(userId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE users SET deletion_requested_at = NULL
         WHERE id = $1 AND deletion_requested_at IS NOT NULL
         RETURNING id`,
        [userId]
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        return false;
      }
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'account_deletion_cancelled', 'user', $1, '{}'::jsonb)`,
        [userId]
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async applyRetention() {
    const draftDays = retentionDays('DRAFT_RETENTION_DAYS', 365);
    const aiDays = retentionDays('AI_SESSION_ANONYMIZE_DAYS', 365);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const drafts = await client.query(
        `DELETE FROM cases
         WHERE status = 'draft' AND is_public = false
           AND updated_at < now() - ($1::text || ' days')::interval`,
        [draftDays]
      );
      await client.query(
        `UPDATE feedback SET user_id = NULL, feedback_text = NULL
         WHERE ai_session_id IN (
           SELECT id FROM ai_sessions
           WHERE anonymized_at IS NULL
             AND created_at < now() - ($1::text || ' days')::interval
         )`,
        [aiDays]
      );
      const ai = await client.query(
        `UPDATE ai_sessions
         SET user_id = NULL, case_id = NULL, question = '[anonymized]',
             structured_answer = '{}'::jsonb,
             sensitive_data_ciphertext = NULL, sensitive_data_iv = NULL,
             sensitive_data_tag = NULL, anonymized_at = now()
         WHERE anonymized_at IS NULL
           AND created_at < now() - ($1::text || ' days')::interval`,
        [aiDays]
      );
      const dueAccounts = await client.query(
        `SELECT id FROM users
         WHERE deletion_requested_at IS NOT NULL
           AND deletion_requested_at < now() - interval '30 days'
         FOR UPDATE`
      );
      const accountIds = dueAccounts.rows.map((row) => row.id);
      if (accountIds.length) {
        await client.query(
          `DELETE FROM feedback
           WHERE user_id = ANY($1::uuid[])
              OR assessment_id IN (
                SELECT id FROM assessments WHERE user_id = ANY($1::uuid[])
              )`,
          [accountIds]
        );
        await client.query(
          `DELETE FROM assessments WHERE user_id = ANY($1::uuid[])`,
          [accountIds]
        );
        await client.query(
          `UPDATE ai_sessions
           SET user_id = NULL, case_id = NULL, question = '[anonymized]',
               structured_answer = '{}'::jsonb,
               sensitive_data_ciphertext = NULL, sensitive_data_iv = NULL,
               sensitive_data_tag = NULL, anonymized_at = COALESCE(anonymized_at, now())
           WHERE user_id = ANY($1::uuid[])`,
          [accountIds]
        );
        await client.query(
          `DELETE FROM cases
           WHERE created_by = ANY($1::uuid[]) AND is_public = false`,
          [accountIds]
        );
        await client.query(
          `UPDATE cases SET created_by = NULL
           WHERE created_by = ANY($1::uuid[]) AND is_public = true`,
          [accountIds]
        );
        await client.query(
          `UPDATE audit_logs SET entity_id = NULL, metadata = '{}'::jsonb
           WHERE entity_type = 'user' AND entity_id = ANY($1::uuid[])`,
          [accountIds]
        );
      }
      const deletions = accountIds.length
        ? await client.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [accountIds])
        : { rowCount: 0 };
      await client.query(
        `INSERT INTO audit_logs (action, entity_type, metadata)
         VALUES ('privacy_retention_applied', 'system',
                 jsonb_build_object('draftsDeleted', $1::int,
                   'aiSessionsAnonymized', $2::int, 'accountsDeleted', $3::int))`,
        [drafts.rowCount, ai.rowCount, deletions.rowCount]
      );
      await client.query('COMMIT');
      return {
        draftsDeleted: drafts.rowCount,
        aiSessionsAnonymized: ai.rowCount,
        accountsDeleted: deletions.rowCount
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = { PgPrivacyRepository };
