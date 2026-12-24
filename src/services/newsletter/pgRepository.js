class PgNewsletterRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async requestSubscription({ email, tokenHash, expiresAt, consentVersion }) {
    await this.pool.query(
      `INSERT INTO newsletter_subscriptions (
         email, confirmation_token_hash, confirmation_expires_at,
         consented_at, consent_version
       )
       VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (email) DO UPDATE SET
         confirmation_token_hash = EXCLUDED.confirmation_token_hash,
         confirmation_expires_at = EXCLUDED.confirmation_expires_at,
         consented_at = now(),
         consent_version = EXCLUDED.consent_version,
         updated_at = now()`,
      [email, tokenHash, expiresAt, consentVersion]
    );
  }

  async confirmSubscription(tokenHash) {
    const result = await this.pool.query(
      `UPDATE newsletter_subscriptions
       SET confirmed_at = COALESCE(confirmed_at, now()),
           confirmation_token_hash = NULL,
           confirmation_expires_at = NULL,
           updated_at = now()
       WHERE confirmation_token_hash = $1
         AND confirmation_expires_at > now()
       RETURNING id`,
      [tokenHash]
    );
    return result.rowCount === 1;
  }
}

module.exports = { PgNewsletterRepository };
