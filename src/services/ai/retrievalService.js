function vectorLiteral(vector) {
  if (!Array.isArray(vector) || vector.length === 0
    || vector.length > 2000 || vector.some((value) => !Number.isFinite(value))) {
    throw new Error('The query embedding is invalid.');
  }
  return `[${vector.join(',')}]`;
}

function rankedFusion(keywordRows, vectorRows, limit) {
  const results = new Map();
  const addRanked = (rows) => rows.forEach((row, index) => {
    const current = results.get(row.id) || { ...row, score: 0 };
    current.score += 1 / (60 + index + 1);
    results.set(row.id, current);
  });
  addRanked(keywordRows);
  addRanked(vectorRows);
  return [...results.values()]
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, limit);
}

const keywordSearchSql = `
  SELECT p.id, p.record_id, p.passage_index, p.passage_text,
         r.category, r.title, r.disciplines, r.country_regions, r.locale,
         r.source, r.source_url, r.license, r.version, r.date_retrieved,
         r.evidence_level, r.reviewer, r.reviewed_at, r.status, r.payload,
         ts_rank_cd(p.search_vector, websearch_to_tsquery('simple', $1)) AS raw_score
  FROM knowledge_passages p
  JOIN knowledge_records r ON r.id = p.record_id
  WHERE r.status = 'published'
    AND r.source IS NOT NULL AND r.source_url IS NOT NULL
    AND r.license IS NOT NULL AND r.version IS NOT NULL
    AND r.date_retrieved IS NOT NULL AND r.evidence_level IS NOT NULL
    AND r.reviewer IS NOT NULL AND r.reviewed_at IS NOT NULL
    AND btrim(r.source) <> '' AND btrim(r.source_url) <> ''
    AND btrim(r.license) <> '' AND btrim(r.version) <> ''
    AND btrim(r.evidence_level) <> '' AND btrim(r.reviewer) <> ''
    AND ($2::text IS NULL OR cardinality(r.disciplines) = 0 OR $2 = ANY(r.disciplines))
    AND ($3::text IS NULL OR cardinality(r.country_regions) = 0 OR EXISTS (
      SELECT 1 FROM unnest(r.country_regions) region WHERE lower(region) = lower($3)
    ))
    AND ($4::text IS NULL OR r.locale = lower($4) OR r.locale = lower(split_part($4, '-', 1)))
    AND ($5::text IS NULL OR r.category = $5)
    AND p.search_vector @@ websearch_to_tsquery('simple', $1)
  ORDER BY raw_score DESC, p.id
  LIMIT $6
`;

const vectorSearchSql = `
  SELECT p.id, p.record_id, p.passage_index, p.passage_text,
         r.category, r.title, r.disciplines, r.country_regions, r.locale,
         r.source, r.source_url, r.license, r.version, r.date_retrieved,
         r.evidence_level, r.reviewer, r.reviewed_at, r.status, r.payload,
         p.embedding <=> $1::vector AS raw_score
  FROM knowledge_passages p
  JOIN knowledge_records r ON r.id = p.record_id
  WHERE r.status = 'published'
    AND r.source IS NOT NULL AND r.source_url IS NOT NULL
    AND r.license IS NOT NULL AND r.version IS NOT NULL
    AND r.date_retrieved IS NOT NULL AND r.evidence_level IS NOT NULL
    AND r.reviewer IS NOT NULL AND r.reviewed_at IS NOT NULL
    AND btrim(r.source) <> '' AND btrim(r.source_url) <> ''
    AND btrim(r.license) <> '' AND btrim(r.version) <> ''
    AND btrim(r.evidence_level) <> '' AND btrim(r.reviewer) <> ''
    AND ($2::text IS NULL OR cardinality(r.disciplines) = 0 OR $2 = ANY(r.disciplines))
    AND ($3::text IS NULL OR cardinality(r.country_regions) = 0 OR EXISTS (
      SELECT 1 FROM unnest(r.country_regions) region WHERE lower(region) = lower($3)
    ))
    AND ($4::text IS NULL OR r.locale = lower($4) OR r.locale = lower(split_part($4, '-', 1)))
    AND ($5::text IS NULL OR r.category = $5)
    AND p.embedding_model = $6
    AND p.embedding IS NOT NULL
  ORDER BY p.embedding <=> $1::vector, p.id
  LIMIT $7
`;

class PgKnowledgeRetriever {
  constructor(pool, embeddingProvider) {
    if (!embeddingProvider || typeof embeddingProvider.embed !== 'function') {
      throw new Error('An embedding provider is required for hybrid knowledge search.');
    }
    this.pool = pool;
    this.embeddingProvider = embeddingProvider;
    this.embeddingModel = embeddingProvider.identifier || embeddingProvider.model;
  }

  async search(query, filters = {}) {
    const normalizedQuery = String(query || '').trim();
    if (!normalizedQuery) return [];
    if (filters.status && filters.status !== 'published') {
      throw new Error('Knowledge search only returns published records.');
    }
    const limit = Number.isInteger(filters.limit)
      ? Math.min(Math.max(filters.limit, 1), 20)
      : 5;
    const candidateLimit = Math.min(limit * 4, 80);
    const embedding = vectorLiteral(await this.embeddingProvider.embed(normalizedQuery));
    const discipline = filters.discipline ? String(filters.discipline).trim().toLowerCase() : null;
    const countryRegion = filters.countryRegion
      ? String(filters.countryRegion).trim()
      : null;
    const locale = filters.locale ? String(filters.locale).trim() : null;
    const category = filters.category ? String(filters.category).trim() : null;
    const keywordResults = await this.pool.query(keywordSearchSql, [
      normalizedQuery,
      discipline,
      countryRegion,
      locale,
      category,
      candidateLimit
    ]);
    const vectorResults = await this.pool.query(vectorSearchSql, [
      embedding,
      discipline,
      countryRegion,
      locale,
      category,
      this.embeddingModel,
      candidateLimit
    ]);
    return rankedFusion(keywordResults.rows, vectorResults.rows, limit)
      .map((row) => ({
        id: row.id,
        recordId: row.record_id,
        category: row.category,
        title: row.title,
        text: row.passage_text,
        discipline: row.disciplines,
        countryRegion: row.country_regions,
        locale: row.locale,
        source: row.source,
        sourceUrl: row.source_url,
        license: row.license,
        version: row.version,
        dateRetrieved: row.date_retrieved,
        evidenceLevel: row.evidence_level,
        reviewer: row.reviewer,
        reviewedAt: row.reviewed_at,
        status: row.status,
        score: row.score
      }));
  }
}

module.exports = {
  PgKnowledgeRetriever,
  rankedFusion,
  vectorLiteral,
  keywordSearchSql,
  vectorSearchSql
};
