class PgAIRepository {
  constructor(pool) {
    this.pool = pool;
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
    const result = await this.pool.query(
      `INSERT INTO ai_sessions (
         user_id, case_id, question, structured_answer, model_name,
         model_version, sources_used, latency_ms
       )
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8)
       RETURNING id, created_at`,
      [
        userId,
        caseId,
        question,
        JSON.stringify(answer),
        modelName,
        modelVersion,
        JSON.stringify(sourcesUsed),
        latencyMs
      ]
    );
    return result.rows[0];
  }
}

module.exports = { PgAIRepository };
