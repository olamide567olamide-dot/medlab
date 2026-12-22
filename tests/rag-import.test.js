const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeRecord,
  splitPassages
} = require('../ai/rag/normalize');
const { parseCsv, readXlsx, recordsFromJson } = require('../ai/rag/fileReader');
const { PgKnowledgeRepository } = require('../ai/rag/knowledgeRepository');
const { quoteIdentifier, summarizeReport } = require('../ai/rag/import');
const {
  MockEmbeddingProvider,
  OpenAICompatibleEmbeddingProvider
} = require('../src/services/ai/embeddingProvider');

function storedZip(entries) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const [name, content] of entries) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(content);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBytes, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralParts.push(centralHeader, nameBytes);
    localOffset += localHeader.length + nameBytes.length + data.length;
  }
  const centralOffset = localOffset;
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function inlineCell(reference, value) {
  return `<c r="${reference}" t="inlineStr"><is><t>${value}</t></is></c>`;
}

test('CSV parser preserves quoted commas, escaped quotes, and embedded newlines', () => {
  const records = parseCsv(
    'category,title,content\r\nconditions,Example,"A quoted, reviewed ""passage"""\r\n'
      + 'guidelines,Second,"Line one\nLine two"\r\n'
  );
  assert.equal(records.length, 2);
  assert.equal(records[0].content, 'A quoted, reviewed "passage"');
  assert.equal(records[1].content, 'Line one\nLine two');
});

test('xlsx reader parses a workbook sheet without extracting archive paths', () => {
  const headers = [
    'category', 'title', 'content', 'source', 'source_url', 'license',
    'version', 'date_retrieved', 'evidence_level', 'reviewer', 'reviewed_at', 'status'
  ];
  const values = [
    'conditions', 'Synthetic condition', 'Reviewed example passage',
    'Test authority', 'https://example.org/source', 'CC BY 4.0',
    '1.0', '2026-01-01', 'synthetic', 'Reviewer', '2026-01-02', 'published'
  ];
  const headerRow = `<row r="1">${headers.map((value, index) => (
    inlineCell(`${String.fromCharCode(65 + index)}1`, value)
  )).join('')}</row>`;
  const dataRow = `<row r="2">${values.map((value, index) => (
    inlineCell(`${String.fromCharCode(65 + index)}2`, value)
  )).join('')}</row>`;
  const workbook = [
    ['xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="conditions" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${headerRow}${dataRow}</sheetData></worksheet>`]
  ];

  const records = readXlsx(storedZip(workbook));
  assert.equal(records.length, 1);
  assert.equal(records[0].inferredCategory, 'conditions');
  assert.equal(records[0].record.title, 'Synthetic condition');
  assert.equal(records[0].record.source_url, 'https://example.org/source');
});

test('JSON files support category-keyed and records-array formats', () => {
  const grouped = recordsFromJson({
    conditions: [{ title: 'Synthetic condition' }],
    nursing_content: [{ title: 'Synthetic nursing passage' }]
  });
  const records = recordsFromJson({
    records: [{ category: 'symptom', title: 'Synthetic symptom' }]
  });

  assert.deepEqual(grouped.map((item) => item.inferredCategory), ['conditions', 'nursing_content']);
  assert.equal(records[0].record.category, 'symptom');
});

test('normalizer demotes incomplete published records and splits long text with overlap', () => {
  const incomplete = normalizeRecord({
    category: 'condition',
    title: 'Synthetic record',
    content: 'De-identified educational content.',
    status: 'published'
  });
  assert.equal(incomplete.status, 'review');
  assert.equal(incomplete.sourceUrl, null);
  assert.equal(incomplete.dateRetrieved, null);

  const longText = 'passage '.repeat(500);
  const passages = splitPassages(longText, { maximumLength: 300, overlap: 30 });
  assert.ok(passages.length > 3);
  assert.ok(passages.every((passage) => passage.length <= 300));
  assert.ok(passages[0].slice(-120).includes(passages[1].slice(0, 10)));
});

test('import repository upserts records and skips unchanged embeddings unless re-ingesting', async () => {
  const state = {
    record: null,
    passages: 0,
    embeddingCalls: 0,
    sql: []
  };
  const client = {
    async query(sql, values = []) {
      state.sql.push(sql);
      if (sql.startsWith('INSERT INTO knowledge_records')) {
        state.record = {
          id: 'record-1',
          category: values[2],
          contentHash: values[18]
        };
        return { rows: [{ id: 'record-1' }] };
      }
      if (sql.startsWith('INSERT INTO knowledge_passages')) {
        state.passages += 1;
        state.embeddingModel = values[4];
      }
      return { rows: [] };
    },
    release() {}
  };
  const pool = {
    async query() {
      if (!state.record) return { rows: [] };
      return {
        rows: [{
          id: state.record.id,
          category: state.record.category,
          content_hash: state.record.contentHash,
          embedding_model: state.embeddingModel,
          has_passages: state.passages > 0
        }]
      };
    },
    async connect() { return client; }
  };
  const embeddingProvider = {
    model: 'test-embeddings',
    async embedMany(texts) {
      state.embeddingCalls += 1;
      return texts.map(() => [0.1, 0.2, 0.3]);
    }
  };
  const repository = new PgKnowledgeRepository(pool, embeddingProvider);
  const record = normalizeRecord({
    category: 'symptoms',
    title: 'Synthetic symptom',
    content: 'Reviewed test passage with sufficient description.'
  });

  const created = await repository.upsert(record);
  const unchanged = await repository.upsert(record);
  const reingested = await repository.upsert(record, { forceEmbeddings: true });
  await repository.upsert({ ...record, category: 'conditions' });

  assert.equal(created.created, true);
  assert.equal(unchanged.unchanged, true);
  assert.equal(reingested.updated, true);
  assert.equal(state.embeddingCalls, 2);
  assert.equal(state.sql.filter((sql) => sql === 'BEGIN').length, 4);
  assert.ok(state.sql.some((sql) => sql.includes('INSERT INTO symptoms')));
  assert.ok(state.sql.some((sql) => sql.startsWith('DELETE FROM symptoms')));
});

test('database-source identifiers are restricted and quality reports count missing metadata', () => {
  assert.equal(quoteIdentifier('knowledge_import_source', 'table'), '"knowledge_import_source"');
  assert.throws(() => quoteIdentifier('records; DROP TABLE users', 'table'), /simple PostgreSQL identifier/);
  const summary = summarizeReport([
    { missing_source: true, missing_review: true, missing_retrieval_date: true },
    { missing_source: false, missing_review: true, missing_retrieval_date: false }
  ]);
  assert.deepEqual(summary, {
    recordsWithIssues: 2,
    missingSources: 1,
    missingReviewDates: 2,
    missingRetrievalDates: 1,
    missingLicenses: 0,
    missingVersions: 0,
    missingEvidenceLevels: 0
  });
});

test('embedding providers batch and validate vectors for storage and search', async () => {
  const mock = new MockEmbeddingProvider({ model: 'hash-test', dimensions: 16 });
  const mockVectors = await mock.embedMany(['synthetic condition', 'synthetic symptom']);
  assert.equal(mockVectors.length, 2);
  assert.ok(mockVectors.every((vector) => vector.length === 16));

  let request;
  const hosted = new OpenAICompatibleEmbeddingProvider({
    baseUrl: 'https://ai.example.org/v1',
    apiKey: 'test-only',
    model: 'embedding-model',
    dimensions: 2,
    timeoutMs: 1000,
    maxRetries: 0,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        async json() {
          return {
            data: [
              { index: 1, embedding: [0, 1] },
              { index: 0, embedding: [1, 0] }
            ]
          };
        }
      };
    }
  });
  const vectors = await hosted.embedMany(['first', 'second']);
  assert.equal(request.url, 'https://ai.example.org/v1/embeddings');
  assert.deepEqual(vectors, [[1, 0], [0, 1]]);
});
