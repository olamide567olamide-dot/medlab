class PgAuthRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async createUser({ name, email, passwordHash, profile }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `INSERT INTO users (
           display_name, email, password_hash, account_status,
           terms_accepted_at, privacy_accepted_at
         )
         VALUES ($1, $2, $3, 'pending_verification', now(), now())
         RETURNING id, display_name AS name, email, role`,
        [name, email, passwordHash]
      );
      const user = result.rows[0];
      await client.query(
        `INSERT INTO profiles (
           user_id, discipline, level, country, institution, language
         )
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          user.id,
          profile.discipline,
          profile.level,
          profile.country,
          profile.institution || null,
          profile.language
        ]
      );
      await client.query(
        `INSERT INTO consent_records (user_id, consent_type, policy_version, granted)
         VALUES ($1, 'terms', 'current', true), ($1, 'privacy', 'current', true)`,
        [user.id]
      );
      await client.query('COMMIT');
      return user;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email) {
    const result = await this.pool.query(
      `SELECT u.id, u.display_name AS name, u.email, u.password_hash,
              u.account_status, u.role, u.failed_login_attempts,
              u.locked_until, u.totp_enabled, u.totp_secret_ciphertext,
              u.totp_secret_iv, u.totp_secret_tag,
              p.discipline, p.level, p.country, p.institution, p.language, p.units,
              p.region, p.data_region
       FROM users u
       LEFT JOIN profiles p ON p.user_id = u.id
       WHERE u.email = $1`,
      [email]
    );
    return result.rows[0] || null;
  }

  async addVerification(userId, type, tokenHash, expiresAt) {
    await this.pool.query(
      `UPDATE verifications
       SET verified_at = now()
       WHERE user_id = $1 AND verification_type = $2 AND verified_at IS NULL`,
      [userId, type]
    );
    await this.pool.query(
      `INSERT INTO verifications (user_id, verification_type, token_hash, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [userId, type, tokenHash, expiresAt]
    );
  }

  async consumeEmailVerification(tokenHash) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT id, user_id
         FROM verifications
         WHERE token_hash = $1 AND verification_type = 'email'
           AND verified_at IS NULL AND expires_at > now()
         FOR UPDATE`,
        [tokenHash]
      );
      if (!result.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }

      const verification = result.rows[0];
      const userResult = await client.query(
        `UPDATE users
         SET email_verified_at = COALESCE(email_verified_at, now()),
             account_status = CASE
               WHEN account_status = 'pending_verification' THEN 'active'
               ELSE account_status
             END
         WHERE id = $1 AND account_status IN ('pending_verification', 'active')
         RETURNING id`,
        [verification.user_id]
      );
      if (!userResult.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        'UPDATE verifications SET verified_at = now() WHERE id = $1',
        [verification.id]
      );
      await client.query('COMMIT');
      return { userId: verification.user_id };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async consumePasswordReset(tokenHash, passwordHash) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT id, user_id
         FROM verifications
         WHERE token_hash = $1 AND verification_type = 'password_reset'
           AND verified_at IS NULL AND expires_at > now()
         FOR UPDATE`,
        [tokenHash]
      );
      if (!result.rows[0]) {
        await client.query('ROLLBACK');
        return false;
      }

      const verification = result.rows[0];
      await client.query(
        'UPDATE users SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL WHERE id = $2',
        [passwordHash, verification.user_id]
      );
      await client.query(
        'UPDATE verifications SET verified_at = now() WHERE id = $1',
        [verification.id]
      );
      await client.query(
        'UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [verification.user_id]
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

  async recordFailedLogin(userId, maxAttempts, lockoutMinutes) {
    await this.pool.query(
      `UPDATE users
       SET failed_login_attempts = failed_login_attempts + 1,
           locked_until = CASE
             WHEN failed_login_attempts + 1 >= $2
               THEN now() + ($3::text || ' minutes')::interval
             ELSE locked_until
           END
       WHERE id = $1`,
      [userId, maxAttempts, lockoutMinutes]
    );
  }

  async clearFailedLogins(userId) {
    await this.pool.query(
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1',
      [userId]
    );
  }

  async createSession(userId, tokenHash, expiresAt) {
    await this.pool.query(
      'INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
      [userId, tokenHash, expiresAt]
    );
  }

  async findSession(tokenHash) {
    const result = await this.pool.query(
      `SELECT u.id, u.display_name AS name, u.email, u.role,
              u.email_verified_at, p.discipline, p.level, p.country,
              p.institution, p.language, p.units, p.region, p.data_region
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN profiles p ON p.user_id = u.id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL
         AND s.expires_at > now() AND u.account_status = 'active'
         AND u.email_verified_at IS NOT NULL`,
      [tokenHash]
    );
    return result.rows[0] || null;
  }

  async rotateSession(oldHash, newHash, expiresAt) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT u.id, u.display_name AS name, u.email, u.role,
                u.email_verified_at, p.discipline, p.level, p.country,
                p.institution, p.language, p.units, p.region, p.data_region
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL
           AND s.expires_at > now() AND u.account_status = 'active'
           AND u.email_verified_at IS NOT NULL
         FOR UPDATE OF s`,
        [oldHash]
      );
      const user = result.rows[0];
      if (!user) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        'UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1',
        [oldHash]
      );
      await client.query(
        'INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
        [user.id, newHash, expiresAt]
      );
      await client.query('COMMIT');
      return user;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async revokeSession(tokenHash) {
    await this.pool.query(
      'UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [tokenHash]
    );
  }

  async getProfile(userId) {
    const result = await this.pool.query(
      `SELECT u.id, u.display_name AS name, u.email, u.role, u.email_verified_at,
              u.deletion_requested_at,
              u.totp_enabled, p.discipline, p.level, p.country,
              p.institution, p.language, p.units, p.region, p.data_region,
              (SELECT status FROM verification_requests
               WHERE user_id = u.id ORDER BY submitted_at DESC LIMIT 1) AS verification_status
       FROM users u
       LEFT JOIN profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [userId]
    );
    return result.rows[0] || null;
  }

  async updateProfile(userId, profile) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE users SET display_name = $1 WHERE id = $2',
        [profile.name, userId]
      );
      await client.query(
        `UPDATE profiles
         SET discipline = $1, level = $2, country = $3,
            institution = $4, language = $5, units = $6, region = $7,
            data_region = $8
         WHERE user_id = $9`,
        [
          profile.discipline,
          profile.level,
          profile.country,
          profile.institution || null,
          profile.language,
          profile.units,
          profile.region || null,
          profile.dataRegion || 'global',
          userId
        ]
      );
      await client.query('COMMIT');
      return this.getProfile(userId);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async createVerificationRequest(userId, documentType, encrypted) {
    const result = await this.pool.query(
      `INSERT INTO verification_requests (
         user_id, document_type, identifier_ciphertext, identifier_iv, identifier_tag
       )
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) WHERE status = 'pending' DO NOTHING
       RETURNING id, status, submitted_at`,
      [userId, documentType, encrypted.ciphertext, encrypted.iv, encrypted.tag]
    );
    return result.rows[0] || null;
  }

  async listPendingVerificationRequests() {
    const result = await this.pool.query(
      `SELECT r.id, r.user_id, u.display_name AS name, u.email,
              r.document_type, r.identifier_ciphertext, r.identifier_iv,
              r.identifier_tag, r.status, r.submitted_at
       FROM verification_requests r
       JOIN users u ON u.id = r.user_id
       WHERE r.status = 'pending'
       ORDER BY r.submitted_at ASC`
    );
    return result.rows;
  }

  async reviewVerificationRequest(id, adminId, status, decisionNote) {
    const result = await this.pool.query(
      `UPDATE verification_requests
       SET status = $1, decision_note = $2, reviewed_by = $3, reviewed_at = now()
       WHERE id = $4 AND status = 'pending'
       RETURNING id, user_id, status, reviewed_at`,
      [status, decisionNote || null, adminId, id]
    );
    return result.rows[0] || null;
  }

  async saveTotpSecret(userId, encrypted) {
    await this.pool.query(
      `UPDATE users SET totp_secret_ciphertext = $1,
                        totp_secret_iv = $2, totp_secret_tag = $3
       WHERE id = $4 AND totp_enabled = false`,
      [encrypted.ciphertext, encrypted.iv, encrypted.tag, userId]
    );
  }

  async getTotpSecret(userId) {
    const result = await this.pool.query(
      `SELECT totp_secret_ciphertext AS ciphertext, totp_secret_iv AS iv,
              totp_secret_tag AS tag, totp_enabled
       FROM users WHERE id = $1`,
      [userId]
    );
    return result.rows[0] || null;
  }

  async enableTotp(userId) {
    await this.pool.query(
      'UPDATE users SET totp_enabled = true WHERE id = $1 AND totp_secret_ciphertext IS NOT NULL',
      [userId]
    );
  }
}

module.exports = { PgAuthRepository };
