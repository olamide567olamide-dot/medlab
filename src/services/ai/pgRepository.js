const { encryptSecret } = require('../auth/crypto');

class PgAIRepository {
  constructor(pool, encryptionKey) {
    this.pool = pool;
    this.encryptionKey = encryptionKey;
  }

  async createSession({
    userId,
    caseId = null,
    question,
    answer,
    modelName,
    modelVersion,
    sourcesUsed,
    latencyMs
  }) {
    if (!this.encryptionKey) throw new Error('AI-session encryption is not configured.');
    const sensitiveData = encryptSecret(JSON.stringify({ question, structuredAnswer: answer }), this.encryptionKey);
    const result = await this.pool.query(
      `INSERT INTO ai_sessions (
         user_id, case_id, question, structured_answer, model_name,
         model_version, sources_used, latency_ms, sensitive_data_ciphertext,
         sensitive_data_iv, sensitive_data_tag
       )
       VALUES ($1, $2, '', '{}'::jsonb, $3, $4, $5::jsonb, $6, $7, $8, $9)
       RETURNING id, created_at`,
      [
        userId,
        caseId,
        modelName,
        modelVersion,
        JSON.stringify(sourcesUsed),
        latencyMs,
        sensitiveData.ciphertext,
        sensitiveData.iv,
        sensitiveData.tag
      ]
    );
    return result.rows[0];
  }
}

module.exports = { PgAIRepository };
