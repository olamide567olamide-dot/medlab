const path = require('node:path');
const { Pool } = require('pg');
const { loadAIConfig } = require('../../src/config');
const { createEmbeddingProvider } = require('../../src/services/ai/embeddingProvider');
const { readKnowledgeFiles } = require('./fileReader');
const { normalizeRecord } = require('./normalize');
const { PgKnowledgeRepository } = require('./knowledgeRepository');

const root = path.resolve(__dirname, '../..');
const defaultDirectory = path.join(root, 'data', 'knowledge');

function quoteIdentifier(identifier, name) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`${name} must be a simple PostgreSQL identifier.`);
  }
  return `"${identifier}"`;
}

async function readDatabaseSource() {
  const sourceUrl = process.env.KNOWLEDGE_SOURCE_DATABASE_URL || process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('Set DATABASE_URL or KNOWLEDGE_SOURCE_DATABASE_URL in .env.');
  const schema = quoteIdentifier(process.env.KNOWLEDGE_SOURCE_SCHEMA || 'public', 'KNOWLEDGE_SOURCE_SCHEMA');
  const table = quoteIdentifier(process.env.KNOWLEDGE_SOURCE_TABLE || 'knowledge_import_source', 'KNOWLEDGE_SOURCE_TABLE');
  const sourcePool = process.env.KNOWLEDGE_SOURCE_DATABASE_URL
    ? new Pool({ connectionString: sourceUrl, max: 1 })
    : require('../../src/services/db/pool');

  try {
    const result = await sourcePool.query(`SELECT * FROM ${schema}.${table} LIMIT 100001`);
    if (result.rows.length > 100000) {
      throw new Error('Database source exceeds the 100,000 record import limit.');
    }
    return result.rows.map((record) => ({ record, inferredCategory: null, origin: 'database source' }));
  } finally {
    if (process.env.KNOWLEDGE_SOURCE_DATABASE_URL) await sourcePool.end();
  }
}

function summarizeReport(rows) {
  return {
    recordsWithIssues: rows.length,
    missingSources: rows.filter((row) => row.missing_source).length,
    missingReviewDates: rows.filter((row) => row.missing_review).length,
    missingRetrievalDates: rows.filter((row) => row.missing_retrieval_date).length,
    missingLicenses: rows.filter((row) => row.missing_license).length,
    missingVersions: rows.filter((row) => row.missing_version).length,
    missingEvidenceLevels: rows.filter((row) => row.missing_evidence_level).length
  };
}

async function runImport({
  source = 'files',
  directory = defaultDirectory,
  forceEmbeddings = false
} = {}) {
  const sourceRows = source === 'database'
    ? await readDatabaseSource()
    : await readKnowledgeFiles(directory);
  if (sourceRows.length === 0) {
    throw new Error('No supported knowledge records were found to import.');
  }

  const records = sourceRows.map(({ record, inferredCategory, origin }, index) => {
    try {
      return normalizeRecord(record, inferredCategory);
    } catch (error) {
      throw new Error(`Invalid record ${index + 1} in ${origin}: ${error.message}`, { cause: error });
    }
  });

  const pool = require('../../src/services/db/pool');
  const config = loadAIConfig();
  const embeddingProvider = createEmbeddingProvider(config);
  const repository = new PgKnowledgeRepository(pool, embeddingProvider);
  const counts = { created: 0, updated: 0, unchanged: 0, passages: 0 };
  try {
    for (const record of records) {
      const result = await repository.upsert(record, { forceEmbeddings });
      counts.created += Number(result.created);
      counts.updated += Number(result.updated);
      counts.unchanged += Number(result.unchanged);
      counts.passages += result.passages;
    }
    const report = await repository.qualityReport();
    console.log(JSON.stringify({
      imported: records.length,
      reingest: forceEmbeddings,
      counts,
      quality: summarizeReport(report)
    }, null, 2));
    return { counts, quality: report };
  } finally {
    await pool.end();
  }
}

async function main() {
  const source = process.argv.includes('--source=database') ? 'database' : 'files';
  const forceEmbeddings = process.argv.includes('--reingest');
  const directoryFlag = process.argv.find((argument) => argument.startsWith('--directory='));
  const directory = directoryFlag
    ? path.resolve(root, directoryFlag.slice('--directory='.length))
    : defaultDirectory;
  await runImport({ source, directory, forceEmbeddings });
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Knowledge import failed.', {
      message: error.message,
      code: error.code || 'UNKNOWN'
    });
    process.exitCode = 1;
  });
}

module.exports = {
  main,
  readDatabaseSource,
  runImport,
  summarizeReport,
  quoteIdentifier
};
