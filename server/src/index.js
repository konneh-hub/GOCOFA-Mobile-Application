import { createClient } from 'redis';

import { assertConfig, config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';

const redis = createClient({ url: config.redisUrl });
let server;

redis.on('error', (error) => {
  console.error('Redis cache client error:', error.message);
});

async function start() {
  assertConfig();
  await pool.query('SELECT 1');
  await redis.connect();
  server = createApp(pool, redis).listen(config.port, () => {
    console.info(`Gocofa API listening on port ${config.port}.`);
  });
}

async function stop(signal) {
  console.info(`Received ${signal}; shutting down.`);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await Promise.all([
    pool.end(),
    redis.isOpen ? redis.quit() : Promise.resolve(),
  ]);
}

process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));

start().catch(async (error) => {
  console.error('API startup failed:', error instanceof Error ? error.message : 'Unknown error');
  await pool.end();
  if (redis.isOpen) await redis.quit();
  process.exitCode = 1;
});
