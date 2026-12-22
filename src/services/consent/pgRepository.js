const COOKIE_POLICY_VERSION = 'cookies-v1';

class PgConsentRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async savePreferences({ userId, anonymousId }, preferences) {
    const client = await this.pool.connect();
    const subjectValue = userId || anonymousId;
    const subjectCondition = userId
      ? 'user_id = $1 AND anonymous_subject_id IS NULL'
      : 'anonymous_subject_id = $1 AND user_id IS NULL';
    const userSubjectId = userId || null;
    const anonymousSubjectId = anonymousId || null;
    const records = [
      ['essential_cookies', true],
      ['analytics_cookies', preferences.analytics],
      ['functional_cookies', preferences.functional]
    ];

    try {
      await client.query('BEGIN');
      for (const [consentType, granted] of records) {
        await client.query(
          `UPDATE consent_records
           SET withdrawn_at = now()
           WHERE ${subjectCondition}
             AND consent_type = $2 AND withdrawn_at IS NULL`,
          [subjectValue, consentType]
        );
        await client.query(
          `INSERT INTO consent_records (
             user_id, anonymous_subject_id, consent_type, policy_version, granted
           )
           VALUES ($1, $2, $3, $4, $5)`,
          [userSubjectId, anonymousSubjectId, consentType, COOKIE_POLICY_VERSION, granted]
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = { COOKIE_POLICY_VERSION, PgConsentRepository };
