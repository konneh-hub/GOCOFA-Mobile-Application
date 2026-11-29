import { assertConfig, config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';

let server;

async function start() {
  assertConfig();
  await pool.query('SELECT 1');
  server = createApp(pool).listen(config.port, () => {
    console.info(`Gocofa API listening on port ${config.port}.`);
  });
}

function stop(signal) {
  console.info(`Received ${signal}; shutting down.`);
  if (!server) {
    void pool.end();
    return;
  }
  server.close(() => {
    void pool.end();
  });
}

process.once('SIGINT', () => stop('SIGINT'));
process.once('SIGTERM', () => stop('SIGTERM'));

start().catch(async (error) => {
  console.error('API startup failed:', error instanceof Error ? error.message : 'Unknown error');
  await pool.end();
  process.exitCode = 1;
});
