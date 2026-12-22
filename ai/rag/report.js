const { getKnowledgeQualityReport } = require('./knowledgeRepository');
const { summarizeReport } = require('./import');
const pool = require('../../src/services/db/pool');

async function main() {
  try {
    const records = await getKnowledgeQualityReport(pool);
    console.log(JSON.stringify({
      summary: summarizeReport(records),
      records
    }, null, 2));
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Knowledge quality report failed.', {
      message: error.message,
      code: error.code || 'UNKNOWN'
    });
    process.exitCode = 1;
  });
}

module.exports = { main };
