const fs = require('node:fs/promises');
const path = require('node:path');
const pool = require('../src/services/db/pool');

const migrationsDirectory = path.join(__dirname, 'migrations');

async function migrate() {
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        migration_name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await fs.readdir(migrationsDirectory))
      .filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name))
      .sort();

    for (const file of files) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE migration_name = $1',
        [file]
      );

      if (applied.rowCount > 0) {
        continue;
      }

      const migration = await fs.readFile(path.join(migrationsDirectory, file), 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(migration);
        await client.query(
          'INSERT INTO schema_migrations (migration_name) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        console.log(`Applied migration: ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        const failure = new Error(
          `Migration failed: ${file} (database error ${error.code || 'UNKNOWN'}).`,
          { cause: error }
        );
        failure.code = error.code;
        throw failure;
      }
    }

    console.log('Database migrations are up to date.');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
