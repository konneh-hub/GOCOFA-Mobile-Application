import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'app-test-secret-with-more-than-thirty-two-bytes';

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
  ]) {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Authentication required.' });
  }
});

test('operational report route is authentication protected', async (context) => {
  const server = createApp({}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/analytics/report`,
  );

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Authentication required.' });
});

test('operational report returns aggregated metrics and CSV for permitted users', async (context) => {
  const reportRows = new Map([
    ['FROM farmers', [{ total: 10, verified: 7, pending: 2, rejected: 1 }]],
    ['FROM farms', [{ total: 4, area_hectares: '20' }]],
    ['FROM cocoa_purchases', [{ total: 8, verified: 4, pending: 3, quantity_kg: '200' }]],
    ['FROM inventory_receipts AS receipts', [{ receipts: 4, quantity_kg: '100' }]],
    ['FROM products', [{ total: 3, verified: 2, listed: 2, remaining_quantity_kg: '50' }]],
    ['FROM users', [{ total: 6 }]],
    ['FROM marketplace_order_requests', [{
      total: 12, pending: 3, confirmed: 4, fulfilled: 2, rejected: 2, cancelled: 1,
    }]],
  ]);
  const pool = {
    async query(sql) {
      if (sql.includes("roles.name <> 'user'")) {
        return { rowCount: 1, rows: [{ authorized: 1 }] };
      }
      if (sql.includes('generate_series')) {
        return {
          rowCount: 6,
          rows: [
            { label: '2026-01', value: '40' },
            { label: '2026-02', value: '30' },
            { label: '2026-03', value: '35' },
            { label: '2026-04', value: '25' },
            { label: '2026-05', value: '45' },
            { label: '2026-06', value: '25' },
          ],
        };
      }
      const match = [...reportRows].find(([fragment]) => sql.includes(fragment));
      if (!match) throw new Error(`Unexpected report query: ${sql}`);
      const rows = match[1];
      return { rowCount: rows.length, rows };
    },
  };
  const server = createApp(pool).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const token = jwt.sign({}, process.env.JWT_SECRET, {
    subject: '00000000-0000-4000-8000-000000000001',
    issuer: 'gocofa-api',
    audience: 'gocofa-app',
  });
  const baseUrl = `http://127.0.0.1:${address.port}/api/analytics/report`;
  const jsonResponse = await fetch(baseUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(jsonResponse.status, 200);
  const report = await jsonResponse.json();
  assert.equal(report.stats.find((stat) => stat.label === 'Registered farmers').value, 10);
  assert.equal(report.stats.find((stat) => stat.label === 'Marketplace stock').value, 50);
  assert.deepEqual(report.charts.find((chart) => chart.title === 'Marketplace order status').items, [
    { label: 'Pending', value: 3 },
    { label: 'Confirmed', value: 4 },
    { label: 'Fulfilled', value: 2 },
    { label: 'Rejected', value: 2 },
    { label: 'Cancelled', value: 1 },
  ]);

  const csvResponse = await fetch(`${baseUrl}?format=csv`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(csvResponse.status, 200);
  assert.match(csvResponse.headers.get('content-disposition'), /attachment; filename=/);
  assert.match(await csvResponse.text(), /stat,Registered farmers,10,/);
});
