const categoryTables = Object.freeze({
  conditions: 'conditions',
  symptoms: 'symptoms',
  lab_tests: 'lab_tests',
  medicines: 'medicines',
  guidelines: 'guidelines',
  nursing_content: 'nursing_content',
  public_health_content: 'public_health_content'
});
const { splitPassages } = require('./normalize');

async function getKnowledgeQualityReport(pool) {
  const result = await pool.query(
    `SELECT id, category, title, status,
            (source IS NULL OR btrim(source) = ''
              OR source_url IS NULL OR btrim(source_url) = '') AS missing_source,
            (date_retrieved IS NULL) AS missing_retrieval_date,
            (reviewed_at IS NULL OR reviewer IS NULL OR btrim(reviewer) = '') AS missing_review,
            (license IS NULL OR btrim(license) = '') AS missing_license,
            (version IS NULL OR btrim(version) = '') AS missing_version,
            (evidence_level IS NULL OR btrim(evidence_level) = '') AS missing_evidence_level
     FROM knowledge_records
     WHERE source IS NULL OR btrim(source) = ''
        OR source_url IS NULL OR btrim(source_url) = ''
        OR date_retrieved IS NULL OR reviewed_at IS NULL
        OR reviewer IS NULL OR btrim(reviewer) = ''
        OR license IS NULL OR btrim(license) = ''
        OR version IS NULL OR btrim(version) = ''
        OR evidence_level IS NULL OR btrim(evidence_level) = ''
     ORDER BY category, title, id`
  );
  return result.rows;
}

function embeddingLiteral(vector) {
  if (!Array.isArray(vector) || vector.length === 0 || vector.length > 2000
    || vector.some((value) => !Number.isFinite(value))) {
    throw new Error('Embedding provider returned an invalid vector.');
  }
  return `[${vector.join(',')}]`;
}

class PgKnowledgeRepository {
  constructor(pool, embeddingProvider) {
    if (!embeddingProvider || typeof embeddingProvider.embedMany !== 'function') {
      throw new Error('An embedding provider with batch support is required for importing knowledge.');
    }
    this.pool = pool;
    this.embeddingProvider = embeddingProvider;
  }

  async makePassageVectors(record) {
    const text = [record.title, record.body].filter(Boolean).join('\n\n');
    const passages = splitPassages(text);
    const vectors = [];
    for (let offset = 0; offset < passages.length; offset += 64) {
      const batch = passages.slice(offset, offset + 64);
      vectors.push(...await this.embeddingProvider.embedMany(batch));
    }
    if (vectors.length !== passages.length) {
      throw new Error('Embedding provider returned an incomplete batch.');
    }
    vectors.forEach(embeddingLiteral);
    return passages.map((passage, index) => ({
      text: passage,
      vector: vectors[index]
    }));
  }

  async upsert(record, { forceEmbeddings = false } = {}) {
    const table = categoryTables[record.category];
    if (!table) throw new Error('Knowledge record category is unsupported.');
    const existingResult = await this.pool.query(
      `SELECT r.id, r.category, r.content_hash,
              COALESCE((
                SELECT p.embedding_model
                FROM knowledge_passages p
                WHERE p.record_id = r.id
                ORDER BY p.passage_index
                LIMIT 1
              ), '') AS embedding_model,
              EXISTS (
                SELECT 1 FROM knowledge_passages p WHERE p.record_id = r.id
              ) AS has_passages
       FROM knowledge_records r
       WHERE r.source_key = $1`,
      [record.sourceKey]
    );
    const existing = existingResult.rows[0];
    const embeddingModel = this.embeddingProvider.identifier || this.embeddingProvider.model;
    const needsEmbeddings = forceEmbeddings || !existing
      || existing.content_hash !== record.contentHash
      || existing.embedding_model !== embeddingModel
      || !existing.has_passages;
    const passages = needsEmbeddings ? await this.makePassageVectors(record) : [];
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      const result = await client.query(
        `INSERT INTO knowledge_records (
           source_key, external_id, category, title, body, payload,
           disciplines, country_regions, locale, source, source_url, license,
           version, date_retrieved, evidence_level, reviewer, reviewed_at,
           status, content_hash
         )
         VALUES (
           $1, $2, $3, $4, $5, $6::jsonb,
           $7::text[], $8::text[], $9, $10, $11, $12,
           $13, $14::date, $15, $16, $17::timestamptz, $18, $19
         )
         ON CONFLICT (source_key) DO UPDATE SET
           external_id = EXCLUDED.external_id,
           category = EXCLUDED.category,
           title = EXCLUDED.title,
           body = EXCLUDED.body,
           payload = EXCLUDED.payload,
           disciplines = EXCLUDED.disciplines,
           country_regions = EXCLUDED.country_regions,
           locale = EXCLUDED.locale,
           source = EXCLUDED.source,
           source_url = EXCLUDED.source_url,
           license = EXCLUDED.license,
           version = EXCLUDED.version,
           date_retrieved = EXCLUDED.date_retrieved,
           evidence_level = EXCLUDED.evidence_level,
           reviewer = EXCLUDED.reviewer,
           reviewed_at = EXCLUDED.reviewed_at,
           status = EXCLUDED.status,
           content_hash = EXCLUDED.content_hash,
           updated_at = now()
         RETURNING id`,
        [
          record.sourceKey,
          record.externalId,
          record.category,
          record.title,
          record.body,
          JSON.stringify(record.payload),
          record.disciplines,
          record.countryRegions,
          record.locale,
          record.source,
          record.sourceUrl,
          record.license,
          record.version,
          record.dateRetrieved,
          record.evidenceLevel,
          record.reviewer,
          record.reviewedAt,
          record.status,
          record.contentHash
        ]
      );
      const recordId = result.rows[0].id;
      if (existing && existing.category !== record.category) {
        const previousTable = categoryTables[existing.category];
        if (!previousTable) throw new Error('Stored knowledge record category is unsupported.');
        await client.query(`DELETE FROM ${previousTable} WHERE record_id = $1`, [recordId]);
      }
      await client.query(
        `INSERT INTO ${table} (record_id, name, details)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (record_id) DO UPDATE SET
           name = EXCLUDED.name,
           details = EXCLUDED.details`,
        [recordId, record.title, JSON.stringify(record.payload)]
      );

      if (needsEmbeddings) {
        await client.query('DELETE FROM knowledge_passages WHERE record_id = $1', [recordId]);
        for (const [index, passage] of passages.entries()) {
          await client.query(
            `INSERT INTO knowledge_passages (
               record_id, passage_index, passage_text, embedding, embedding_model
             )
             VALUES ($1, $2, $3, $4::vector, $5)`,
            [
              recordId,
              index,
              passage.text,
              embeddingLiteral(passage.vector),
              embeddingModel
            ]
          );
        }
      }
      await client.query('COMMIT');
      return {
        recordId,
        created: !existing,
        updated: Boolean(existing && needsEmbeddings),
        unchanged: Boolean(existing && !needsEmbeddings),
        passages: needsEmbeddings ? passages.length : 0
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async qualityReport() {
    return getKnowledgeQualityReport(this.pool);
  }
}

module.exports = {
  PgKnowledgeRepository,
  categoryTables,
  embeddingLiteral,
  getKnowledgeQualityReport
};
