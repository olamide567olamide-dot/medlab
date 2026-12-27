require('dotenv').config();

const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required. Copy .env.example to .env and configure PostgreSQL.');
}

let parsedConnection;

try {
  parsedConnection = new URL(connectionString);
} catch {
  throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
}

if (!['postgres:', 'postgresql:'].includes(parsedConnection.protocol)) {
  throw new Error('DATABASE_URL must use the postgres:// or postgresql:// protocol.');
}

const poolConfig = { connectionString };
if (parsedConnection.searchParams.get('sslmode') === 'require') {
  parsedConnection.searchParams.delete('sslmode');
  poolConfig.connectionString = parsedConnection.toString();
  poolConfig.ssl = { rejectUnauthorized: true };
}

const pool = new Pool(poolConfig);

pool.on('error', (error) => {
  console.error('Unexpected idle PostgreSQL client error.', {
    code: error.code || 'UNKNOWN'
  });
});

module.exports = pool;
