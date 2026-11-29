import pg from 'pg';

import { config } from './config.js';

const { Pool } = pg;
let connectionString = config.databaseUrl;

if (config.databaseHostOverride) {
  const databaseUrl = new URL(config.databaseUrl);
  databaseUrl.hostname = config.databaseHostOverride;
  connectionString = databaseUrl.toString();
}

export const pool = new Pool({
  connectionString,
  ssl: config.databaseSsl ? { rejectUnauthorized: true } : undefined,
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL client error:', error.message);
});
