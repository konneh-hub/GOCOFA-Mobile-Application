import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

const { createApp } = await import('../src/app.js');

test('unmatched API routes include the method and path in the error', async (context) => {
  const server = createApp({}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const response = await fetch(`http://127.0.0.1:${address.port}/api/api/inventory?source=test`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: 'Route not found: GET /api/api/inventory.',
  });
});

test('canonical and legacy module analytics routes remain permission protected', async (context) => {
  const server = createApp({}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  assert.ok(address && typeof address === 'object');

  for (const path of [
    '/api/analytics/modules/inventory-management',
    '/api/analytics/mopdules/inventory-management',
    '/api/reports/farmers',
  ]) {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Authentication required.' });
  }
});
