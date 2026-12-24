const pool = require('../src/services/db/pool');
const { loadConfig } = require('../src/config');
const { encryptSecret } = require('../src/services/auth/crypto');

async function run() {
  const { encryptionKey } = loadConfig();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cases = await client.query(
      `SELECT id, case_data FROM cases
       WHERE is_public = false
         AND case_data_ciphertext IS NULL
       FOR UPDATE`
    );
    for (const row of cases.rows) {
      const encrypted = encryptSecret(JSON.stringify(row.case_data), encryptionKey);
      await client.query(
        `UPDATE cases SET case_data = '{}'::jsonb, title = 'Private de-identified case',
           presentation = 'Encrypted case details', history = '{}'::jsonb,
           findings = '{}'::jsonb, reasoning_question = 'Encrypted case details',
           case_data_ciphertext = $2, case_data_iv = $3, case_data_tag = $4
         WHERE id = $1`,
        [row.id, encrypted.ciphertext, encrypted.iv, encrypted.tag]
      );
    }

    const versions = await client.query(
      `SELECT v.id, v.case_data FROM case_versions v
       JOIN cases c ON c.id = v.case_id
      WHERE c.is_public = false
         AND v.case_data_ciphertext IS NULL
       FOR UPDATE OF v`
    );
    for (const row of versions.rows) {
      const encrypted = encryptSecret(JSON.stringify(row.case_data), encryptionKey);
      await client.query(
        `UPDATE case_versions
         SET case_data = '{}'::jsonb, title = 'Private de-identified case',
             presentation = 'Encrypted case details', history = '{}'::jsonb,
             findings = '{}'::jsonb, reasoning_question = 'Encrypted case details',
             case_data_ciphertext = $2, case_data_iv = $3, case_data_tag = $4
         WHERE id = $1`,
        [row.id, encrypted.ciphertext, encrypted.iv, encrypted.tag]
      );
    }

    const sessions = await client.query(
      `SELECT id, question, structured_answer FROM ai_sessions
       WHERE sensitive_data_ciphertext IS NULL
       FOR UPDATE`
    );
    for (const row of sessions.rows) {
      const encrypted = encryptSecret(JSON.stringify({
        question: row.question,
        structuredAnswer: row.structured_answer
      }), encryptionKey);
      await client.query(
        `UPDATE ai_sessions
         SET question = '', structured_answer = '{}'::jsonb,
             sensitive_data_ciphertext = $2, sensitive_data_iv = $3,
             sensitive_data_tag = $4
         WHERE id = $1`,
        [row.id, encrypted.ciphertext, encrypted.iv, encrypted.tag]
      );
    }
    await client.query('COMMIT');
    console.log('Encrypted existing private data.', {
      cases: cases.rowCount,
      caseVersions: versions.rowCount,
      aiSessions: sessions.rowCount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((error) => {
  console.error('Private-data encryption failed.', { message: error.message, code: error.code || 'UNKNOWN' });
  process.exitCode = 1;
});
