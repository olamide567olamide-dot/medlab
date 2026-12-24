const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Pool } = require('pg');

function connectionDetails(connectionString, label) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${label} must be a valid PostgreSQL connection URL.`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.pathname.slice(1)) {
    throw new Error(`${label} must identify a PostgreSQL database.`);
  }
  return {
    host: url.hostname,
    port: url.port || '5432',
    database: decodeURIComponent(url.pathname.slice(1)),
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    sslmode: url.searchParams.get('sslmode') || 'prefer'
  };
}

function pgArguments(connection, extra) {
  return [
    '--host', connection.host,
    '--port', connection.port,
    '--username', connection.username,
    '--no-password',
    ...extra
  ];
}

function runCommand(command, args, connection) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      env: {
        ...process.env,
        PGPASSWORD: connection.password,
        PGSSLMODE: connection.sslmode
      },
      stdio: ['ignore', 'ignore', 'ignore']
    });
    child.once('error', (error) => reject(new Error(`${command} could not start: ${error.message}`)));
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} failed with exit code ${code}.`));
    });
  });
}

async function restoreTest() {
  const sourceUrl = process.env.STAGING_DATABASE_URL;
  const targetUrl = process.env.DATABASE_RESTORE_TEST_URL;
  if (!sourceUrl || !targetUrl) {
    throw new Error('STAGING_DATABASE_URL and DATABASE_RESTORE_TEST_URL are required.');
  }
  const source = connectionDetails(sourceUrl, 'STAGING_DATABASE_URL');
  const target = connectionDetails(targetUrl, 'DATABASE_RESTORE_TEST_URL');
  if (source.host === target.host && source.port === target.port && source.database === target.database) {
    throw new Error('The restore-test database must not be the source database.');
  }

  const sourcePool = new Pool({ connectionString: sourceUrl, connectionTimeoutMillis: 10_000 });
  const targetPool = new Pool({ connectionString: targetUrl, connectionTimeoutMillis: 10_000 });
  const workingDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'unify-medic-restore-test-'));
  const dumpPath = path.join(workingDirectory, 'staging.dump');
  try {
    await sourcePool.query('SELECT 1');
    const targetState = await targetPool.query(`
      SELECT count(*)::integer AS object_count
      FROM pg_class relation
      JOIN pg_namespace schema ON schema.oid = relation.relnamespace
      WHERE schema.nspname = 'public'
        AND relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    `);
    if (targetState.rows[0].object_count !== 0) {
      throw new Error('The restore-test database must be empty; no objects were changed.');
    }

    await runCommand('pg_dump', pgArguments(source, [
      '--format=custom',
      '--no-owner',
      '--no-acl',
      '--file', dumpPath,
      '--dbname', source.database
    ]), source);
    await runCommand('pg_restore', pgArguments(target, [
      '--exit-on-error',
      '--no-owner',
      '--no-acl',
      '--dbname', target.database,
      dumpPath
    ]), target);

    const restored = await targetPool.query(`
      SELECT to_regclass('public.users') AS users,
             to_regclass('public.cases') AS cases,
             to_regclass('public.ai_sessions') AS ai_sessions
    `);
    if (Object.values(restored.rows[0]).some((relation) => relation === null)) {
      throw new Error('The restored database is missing one or more required application tables.');
    }
    console.log('Staging database dump restored and required tables verified.');
  } finally {
    await Promise.all([sourcePool.end(), targetPool.end()]);
    await fs.rm(workingDirectory, { recursive: true, force: true });
  }
}

if (require.main === module) {
  restoreTest().catch((error) => {
    console.error('Database restore test failed.', error.message);
    process.exitCode = 1;
  });
}

module.exports = { connectionDetails, restoreTest };
