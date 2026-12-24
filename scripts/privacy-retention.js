const pool = require('../src/services/db/pool');
const { PgPrivacyRepository } = require('../src/services/privacy/pgRepository');
const { loadConfig } = require('../src/config');

async function run() {
  const config = loadConfig();
  const repository = new PgPrivacyRepository(pool, config.encryptionKey);
  try {
    const result = await repository.applyRetention();
    console.log('Privacy retention completed.', result);
  } finally {
    await pool.end();
  }
}

run().catch((error) => {
  console.error('Privacy retention failed.', { message: error.message, code: error.code || 'UNKNOWN' });
  process.exitCode = 1;
});
