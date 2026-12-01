import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-bytes';

const { createApp } = await import('../src/app.js');

const userId = '00000000-0000-4000-8000-000000000071';
const agentId = '00000000-0000-4000-8000-000000000072';
const product = {
  id: '00000000-0000-4000-8000-000000000073',
  product_code: 'GOCOFA-PROD-00000001',
  name: 'Grade A Cocoa',
  quantity_kg: '12.500',
  price_per_kg: '8.50',
};

function tokenFor(id) {
  return jwt.sign({}, process.env.JWT_SECRET, {
    subject: id,
    issuer: 'gocofa-api',
    audience: 'gocofa-app',
    expiresIn: '1h',
  });
}

function createMemoryPool() {
  const orders = [];
  let nextOrderNumber = 1;
  return {
    orders,
    async connect() {
      return {
        async query(sql, values = []) {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [] };
          }
          if (sql.includes('SELECT roles.name AS role_name')) {
            const roleName = values[0] === userId ? 'user' : values[0] === agentId ? 'agent' : null;
            return { rows: roleName ? [{ role_name: roleName }] : [] };
          }
          if (sql.includes('FROM products') && sql.includes('FOR UPDATE')) {
            return values[0] === product.product_code ? { rows: [product] } : { rows: [] };
          }
          if (sql.includes('INSERT INTO marketplace_order_requests')) {
            const quantityKg = Number(values[4]);
            const pricePerKg = Number(values[5]);
            const order = {
              order_number: `GOCOFA-ORD-${String(nextOrderNumber++).padStart(8, '0')}`,
              product_code: values[2],
              product_name: values[3],
              quantity_kg: String(quantityKg),
              price_per_kg: String(pricePerKg),
              total_cost: (quantityKg * pricePerKg).toFixed(2),
              status: 'pending',
              created_at: '2026-12-01T12:00:00.000Z',
            };
            orders.push(order);
            return { rows: [order] };
          }
          throw new Error(`Unexpected Marketplace order query: ${sql}`);
        },
        release() {},
      };
    },
  };
}

async function startServer(context) {
  const pool = createMemoryPool();
  const server = createApp(pool).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { baseUrl: `http://127.0.0.1:${address.port}`, pool };
}

test('only registered user accounts can submit pending Marketplace order requests', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const endpoint = `${baseUrl}/api/marketplace/orders`;
  const body = { productCode: product.product_code, quantityKg: 2.5 };

  const guestResponse = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(guestResponse.status, 401);

  const agentResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(agentId)}`,
    },
    body: JSON.stringify(body),
  });
  assert.equal(agentResponse.status, 403);

  const invalidQuantityResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(userId)}`,
    },
    body: JSON.stringify({ ...body, quantityKg: 0 }),
  });
  assert.equal(invalidQuantityResponse.status, 400);

  const overStockResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(userId)}`,
    },
    body: JSON.stringify({ ...body, quantityKg: 20 }),
  });
  assert.equal(overStockResponse.status, 409);

  const userResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(userId)}`,
    },
    body: JSON.stringify(body),
  });
  assert.equal(userResponse.status, 201);
  assert.deepEqual((await userResponse.json()).order, {
    orderNumber: 'GOCOFA-ORD-00000001',
    productCode: product.product_code,
    productName: product.name,
    quantityKg: 2.5,
    pricePerKg: 8.5,
    totalCost: 21.25,
    status: 'pending',
    createdAt: '2026-12-01T12:00:00.000Z',
  });
  assert.equal(pool.orders.length, 1);
});
