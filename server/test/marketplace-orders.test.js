import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-bytes';

const { createApp } = await import('../src/app.js');

const userId = '00000000-0000-4000-8000-000000000071';
const agentId = '00000000-0000-4000-8000-000000000072';
const deniedAgentId = '00000000-0000-4000-8000-000000000074';
const otherUserId = '00000000-0000-4000-8000-000000000075';
const product = {
  id: '00000000-0000-4000-8000-000000000073',
  product_code: 'GOCOFA-PROD-00000001',
  name: 'Grade A Cocoa',
  quantity_kg: '12.500',
  price_per_kg: '8.50',
  fulfilled_quantity_kg: '0.000',
  available: true,
  verification_status: 'verified',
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
  const notifications = [];
  const auditEvents = [];
  const testProduct = { ...product };
  const favorites = new Set();
  const cart = new Map();
  let theme = 'dark';
  let nextOrderNumber = 1;
  const roleFor = (id) => id === userId || id === otherUserId ? 'user' : 'agent';
  const orderPermissions = new Map([
    [agentId, new Set(['read', 'update'])],
    [userId, new Set(['read', 'update'])],
  ]);
  const orderToResponse = (order) => ({
    order_number: order.order_number,
    product_code: order.product_code,
    product_name: order.product_name,
    quantity_kg: order.quantity_kg,
    price_per_kg: order.price_per_kg,
    total_cost: order.total_cost,
    status: order.status,
    created_at: order.created_at,
    reviewed_at: order.reviewed_at,
    rejection_reason: order.rejection_reason,
    cancelled_at: order.cancelled_at ?? null,
    fulfilled_at: order.fulfilled_at ?? null,
    buyer_name: 'Marketplace Buyer',
    buyer_email: 'buyer@example.com',
    buyer_phone: null,
    reviewed_by_name: order.reviewed_by ? 'Marketplace Reviewer' : null,
    fulfilled_by_name: order.fulfilled_by ? 'Marketplace Fulfillment Staff' : null,
  });

  return {
    orders,
    notifications,
    auditEvents,
    product: testProduct,
    async query(sql, values = []) {
      if (sql.includes('roles.name = $2')) {
        const allowed = roleFor(values[0]) === values[1];
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes('permissions.resource = $2')) {
        const roleName = roleFor(values[0]);
        const allowed = roleName !== 'user' &&
          (roleName === 'admin' ||
            (values[1] === 'module_notifications_audit_logs' && values[0] === agentId) ||
            (values[1] === 'module_order_management' &&
              orderPermissions.get(values[0])?.has(values[2])));
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes('FROM audit_logs AS logs')) {
        return {
          rows: auditEvents.map((event, index) => ({
            id: `audit-${index + 1}`,
            actor_user_id: event.actor_user_id,
            actor_name: 'Marketplace Staff',
            action: event.action,
            entity_type: event.entity_type,
            entity_id: event.entity_id,
            details: event.details,
            created_at: '2026-12-01T14:00:00.000Z',
          })),
        };
      }
      if (sql.includes('FROM marketplace_order_notifications AS notifications')) {
        return {
          rows: notifications
            .filter((item) => item.recipient_id === values[0])
            .map((item) => {
              const order = orders.find((candidate) => candidate.id === item.order_id);
              return {
                id: item.id,
                event_type: item.event_type,
                created_at: item.created_at,
                read_at: item.read_at,
                order_number: order.order_number,
                product_name: order.product_name,
              };
            }),
        };
      }
      if (sql.includes('COUNT(*)::INTEGER AS unread_count') &&
          sql.includes('marketplace_order_notifications')) {
        return {
          rows: [{
            unread_count: notifications.filter(
              (item) => item.recipient_id === values[0] && !item.read_at,
            ).length,
          }],
        };
      }
      if (sql.includes('UPDATE marketplace_order_notifications')) {
        for (const notification of notifications) {
          if (notification.recipient_id === values[0] && !notification.read_at) {
            notification.read_at = '2026-12-01T14:00:00.000Z';
          }
        }
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('FROM marketplace_order_requests AS customer_orders')) {
        return {
          rows: orders
            .filter((order) => order.buyer_id === values[0])
            .map((order) => ({
              order_number: order.order_number,
              product_code: order.product_code,
              product_name: order.product_name,
              quantity_kg: order.quantity_kg,
              price_per_kg: order.price_per_kg,
              total_cost: order.total_cost,
              status: order.status,
              created_at: order.created_at,
              reviewed_at: order.reviewed_at,
              rejection_reason: order.rejection_reason,
              cancelled_at: order.cancelled_at ?? null,
              fulfilled_at: order.fulfilled_at ?? null,
              is_unread: ['confirmed', 'rejected', 'fulfilled'].includes(order.status) && !order.customer_read_at,
            })),
        };
      }
      if (sql.includes('SELECT COUNT(*)::INTEGER AS unread_count')) {
        const unreadCount = orders.filter((order) =>
          order.buyer_id === values[0] &&
          ['confirmed', 'rejected', 'fulfilled'].includes(order.status) &&
          !order.customer_read_at,
        ).length;
        return { rows: [{ unread_count: unreadCount }] };
      }
      if (sql.includes('SET customer_read_at = NOW()')) {
        const unreadOrders = orders.filter((order) =>
          order.buyer_id === values[0] &&
          ['confirmed', 'rejected', 'fulfilled'].includes(order.status) &&
          !order.customer_read_at,
        );
        for (const order of unreadOrders) {
          order.customer_read_at = '2026-12-01T14:00:00.000Z';
        }
        return { rowCount: unreadOrders.length, rows: [] };
      }
      if (sql.includes('FROM marketplace_order_requests AS orders')) {
        return { rows: orders.map(orderToResponse) };
      }
      if (sql.includes('FROM marketplace_favorites AS favorites')) {
        return {
          rows: [...favorites].map((productCode) => ({ product_code: productCode })),
          rowCount: favorites.size,
        };
      }
      if (sql.includes('INSERT INTO marketplace_favorites')) {
        if (
          values[1] !== testProduct.product_code ||
          !testProduct.available ||
          Number(testProduct.quantity_kg) <= Number(testProduct.fulfilled_quantity_kg)
        ) {
          return { rowCount: 0, rows: [] };
        }
        favorites.add(values[1]);
        return { rowCount: 1, rows: [{ product_id: testProduct.id }] };
      }
      if (sql.includes('SELECT 1') && sql.includes('marketplace_favorites')) {
        const exists = favorites.has(values[1]);
        return { rowCount: exists ? 1 : 0, rows: exists ? [{}] : [] };
      }
      if (sql.startsWith('DELETE FROM marketplace_favorites')) {
        favorites.delete(values[1]);
        return { rows: [] };
      }
      if (sql.includes('FROM marketplace_cart_items AS cart')) {
        return {
          rows: [...cart.entries()].map(([productId, quantityKg]) => ({
            product_code: testProduct.product_code,
            name: testProduct.name,
            photo_secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/cocoa.jpg',
            photo_public_id: 'cocoa',
            origin_district: 'Kono',
            origin_chiefdom: 'Dama',
            origin_community: 'Kono Town',
            quantity_kg: (Number(testProduct.quantity_kg) - Number(testProduct.fulfilled_quantity_kg)).toFixed(3),
            price_per_kg: testProduct.price_per_kg,
            available: testProduct.available,
            verification_status: testProduct.verification_status,
            product_created_at: '2026-12-01T10:00:00.000Z',
            cart_quantity_kg: quantityKg,
            product_id: productId,
          })),
        };
      }
      if (sql.startsWith('INSERT INTO marketplace_user_preferences')) {
        if (values.length > 1) theme = values[1];
        return { rowCount: 1, rows: [{ theme }] };
      }
      if (sql.includes('SELECT theme FROM marketplace_user_preferences')) {
        return { rows: [{ theme }] };
      }
      throw new Error(`Unexpected Marketplace query: ${sql}`);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [] };
          }
          if (sql.includes('SELECT roles.name AS role_name')) {
            const roleName = values[0] === userId || values[0] === agentId ? roleFor(values[0]) : null;
            return { rows: roleName ? [{ role_name: roleName }] : [] };
          }
          if (sql.includes('SELECT id, product_code, name') && sql.includes('FROM products')) {
            return values[0] === testProduct.product_code &&
              testProduct.available &&
              Number(testProduct.quantity_kg) > Number(testProduct.fulfilled_quantity_kg)
              ? {
                  rows: [{
                    ...testProduct,
                    quantity_kg: (Number(testProduct.quantity_kg) - Number(testProduct.fulfilled_quantity_kg)).toFixed(3),
                  }],
                }
              : { rows: [] };
          }
          if (sql.includes('SELECT quantity_kg, fulfilled_quantity_kg') && sql.includes('FROM products')) {
            return { rows: [testProduct] };
          }
          if (sql.includes('SELECT id, quantity_kg - fulfilled_quantity_kg') && sql.includes('FROM products')) {
            return values[0] === testProduct.product_code
              ? {
                  rows: [{
                    id: testProduct.id,
                    remaining_quantity_kg: Number(testProduct.quantity_kg) - Number(testProduct.fulfilled_quantity_kg),
                    available: testProduct.available,
                    verification_status: testProduct.verification_status,
                  }],
                }
              : { rows: [] };
          }
          if (sql.includes('INSERT INTO marketplace_cart_items')) {
            cart.set(values[1], values[2]);
            return { rows: [] };
          }
          if (sql.includes('FOR UPDATE OF cart, products')) {
            return {
              rows: [...cart.entries()].map(([productId, quantityKg]) => ({
                id: productId,
                product_code: testProduct.product_code,
                name: testProduct.name,
                remaining_quantity_kg: Number(testProduct.quantity_kg) - Number(testProduct.fulfilled_quantity_kg),
                price_per_kg: testProduct.price_per_kg,
                available: testProduct.available,
                verification_status: testProduct.verification_status,
                quantity_kg: quantityKg,
              })),
              rowCount: cart.size,
            };
          }
          if (sql.startsWith('DELETE FROM marketplace_cart_items')) {
            cart.clear();
            return { rows: [] };
          }
          if (sql.includes('INSERT INTO marketplace_order_requests')) {
            const quantityKg = Number(values[4]);
            const pricePerKg = Number(values[5]);
            const order = {
              id: `order-${nextOrderNumber}`,
              product_id: testProduct.id,
              buyer_id: values[0],
              order_number: `GOCOFA-ORD-${String(nextOrderNumber++).padStart(8, '0')}`,
              product_code: values[2],
              product_name: values[3],
              quantity_kg: String(quantityKg),
              price_per_kg: String(pricePerKg),
              total_cost: (quantityKg * pricePerKg).toFixed(2),
              status: 'pending',
              created_at: '2026-12-01T12:00:00.000Z',
              reviewed_at: null,
              reviewed_by: null,
              rejection_reason: null,
              cancelled_at: null,
              fulfilled_at: null,
              fulfilled_by: null,
              customer_read_at: null,
            };
            orders.push(order);
            return { rows: [order] };
          }
          if (sql.includes('INSERT INTO marketplace_order_notifications')) {
            const order = orders.find((item) => item.id === values[0]);
            notifications.push({
              id: `notification-${notifications.length + 1}`,
              recipient_id: order.buyer_id,
              order_id: order.id,
              event_type: values[1],
              created_at: '2026-12-01T13:00:00.000Z',
              read_at: null,
            });
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            auditEvents.push({
              actor_user_id: values[0],
              action: values[1],
              entity_type: values[2],
              entity_id: values[3],
              details: JSON.parse(values[4]),
            });
            return { rowCount: 1, rows: [] };
          }
          if (sql.includes('FROM marketplace_order_requests') && sql.includes('FOR UPDATE')) {
            const order = orders.find((item) => item.order_number === values[0]);
            const matchingOrder = order && (
              !sql.includes('AND buyer_id = $2') || order.buyer_id === values[1]
            ) ? order : null;
            return {
              rows: matchingOrder
                ? [{
                    id: matchingOrder.id,
                    product_id: matchingOrder.product_id,
                    quantity_kg: matchingOrder.quantity_kg,
                    status: matchingOrder.status,
                  }]
                : [],
              rowCount: matchingOrder ? 1 : 0,
            };
          }
          if (sql.startsWith('UPDATE products')) {
            testProduct.fulfilled_quantity_kg = (
              Number(testProduct.fulfilled_quantity_kg) + Number(values[1])
            ).toFixed(3);
            if (Number(testProduct.fulfilled_quantity_kg) >= Number(testProduct.quantity_kg)) {
              testProduct.available = false;
            }
            return { rows: [] };
          }
          if (sql.startsWith('UPDATE marketplace_order_requests')) {
            const order = orders.find((item) => item.id === values[0]);
            if (sql.includes("SET status = 'cancelled'")) {
              order.status = 'cancelled';
              order.cancelled_at = '2026-12-01T13:00:00.000Z';
            } else if (sql.includes("SET status = 'fulfilled'")) {
              order.status = 'fulfilled';
              order.fulfilled_at = '2026-12-01T14:00:00.000Z';
              order.fulfilled_by = values[1];
              order.customer_read_at = null;
            } else {
              order.status = values[1];
              order.reviewed_by = values[2];
              order.reviewed_at = '2026-12-01T13:00:00.000Z';
              order.rejection_reason = values[3];
            }
            return { rows: [] };
          }
          if (sql.includes('FROM marketplace_order_requests AS orders')) {
            const order = orders.find((item) => item.order_number === values[0]);
            return { rows: order ? [orderToResponse(order)] : [] };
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

test('order review is permission-gated and customer roles cannot access internal orders', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const endpoint = `${baseUrl}/api/marketplace/orders`;

  const customerResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${tokenFor(userId)}` },
  });
  assert.equal(customerResponse.status, 403);

  const deniedResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${tokenFor(deniedAgentId)}` },
  });
  assert.equal(deniedResponse.status, 403);

  pool.orders.push({
    id: 'order-1',
    product_id: product.id,
    order_number: 'GOCOFA-ORD-00000001',
    product_code: product.product_code,
    product_name: product.name,
    quantity_kg: '2.500',
    price_per_kg: '8.50',
    total_cost: '21.25',
    status: 'pending',
    created_at: '2026-12-01T12:00:00.000Z',
    reviewed_at: null,
    reviewed_by: null,
    rejection_reason: null,
  });

  const staffResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${tokenFor(agentId)}` },
  });
  assert.equal(staffResponse.status, 200);
  assert.equal((await staffResponse.json()).orders[0].orderNumber, 'GOCOFA-ORD-00000001');

  const customerReviewResponse = await fetch(
    `${endpoint}/GOCOFA-ORD-00000001/review`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor(userId)}`,
      },
      body: JSON.stringify({ status: 'confirmed' }),
    },
  );
  assert.equal(customerReviewResponse.status, 403);

  const deniedReviewResponse = await fetch(
    `${endpoint}/GOCOFA-ORD-00000001/review`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor(deniedAgentId)}`,
      },
      body: JSON.stringify({ status: 'confirmed' }),
    },
  );
  assert.equal(deniedReviewResponse.status, 403);
});

test('customers can view their private order history and clear only their own update count', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const root = `${baseUrl}/api/marketplace/orders/history`;
  const userHeaders = { Authorization: `Bearer ${tokenFor(userId)}` };

  pool.orders.push(
    {
      id: 'my-confirmed-order',
      buyer_id: userId,
      order_number: 'GOCOFA-ORD-00000011',
      product_code: product.product_code,
      product_name: product.name,
      quantity_kg: '2.500',
      price_per_kg: '8.50',
      total_cost: '21.25',
      status: 'confirmed',
      created_at: '2026-12-01T12:00:00.000Z',
      reviewed_at: '2026-12-01T13:00:00.000Z',
      rejection_reason: null,
      customer_read_at: null,
    },
    {
      id: 'my-pending-order',
      buyer_id: userId,
      order_number: 'GOCOFA-ORD-00000012',
      product_code: product.product_code,
      product_name: product.name,
      quantity_kg: '1.000',
      price_per_kg: '8.50',
      total_cost: '8.50',
      status: 'pending',
      created_at: '2026-12-01T11:00:00.000Z',
      reviewed_at: null,
      rejection_reason: null,
      customer_read_at: null,
    },
    {
      id: 'my-fulfilled-order',
      buyer_id: userId,
      order_number: 'GOCOFA-ORD-00000014',
      product_code: product.product_code,
      product_name: product.name,
      quantity_kg: '1.000',
      price_per_kg: '8.50',
      total_cost: '8.50',
      status: 'fulfilled',
      created_at: '2026-12-01T09:00:00.000Z',
      reviewed_at: '2026-12-01T09:30:00.000Z',
      rejection_reason: null,
      cancelled_at: null,
      fulfilled_at: '2026-12-01T10:00:00.000Z',
      customer_read_at: null,
    },
    {
      id: 'another-users-order',
      buyer_id: otherUserId,
      order_number: 'GOCOFA-ORD-00000013',
      product_code: product.product_code,
      product_name: product.name,
      quantity_kg: '4.000',
      price_per_kg: '8.50',
      total_cost: '34.00',
      status: 'rejected',
      created_at: '2026-12-01T10:00:00.000Z',
      reviewed_at: '2026-12-01T10:30:00.000Z',
      rejection_reason: 'Availability changed',
      customer_read_at: null,
    },
  );

  const guestResponse = await fetch(root);
  assert.equal(guestResponse.status, 401);

  const agentResponse = await fetch(root, {
    headers: { Authorization: `Bearer ${tokenFor(agentId)}` },
  });
  assert.equal(agentResponse.status, 403);

  const historyResponse = await fetch(root, { headers: userHeaders });
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  assert.equal(history.orders.length, 3);
  assert.equal(history.unreadCount, 2);
  assert.deepEqual(history.orders.map((order) => order.status).sort(), ['confirmed', 'fulfilled', 'pending']);
  assert.equal(history.orders.find((order) => order.status === 'confirmed').isUnread, true);
  assert.equal(history.orders.find((order) => order.status === 'fulfilled').isUnread, true);
  assert.equal(history.orders.some((order) => order.orderNumber === 'GOCOFA-ORD-00000013'), false);

  const markRead = await fetch(`${root}/read`, {
    method: 'PUT',
    headers: userHeaders,
  });
  assert.equal(markRead.status, 200);
  assert.equal((await markRead.json()).unreadCount, 0);
  assert.ok(pool.orders.find((order) => order.id === 'my-confirmed-order').customer_read_at);
  assert.ok(pool.orders.find((order) => order.id === 'my-fulfilled-order').customer_read_at);
  assert.equal(pool.orders.find((order) => order.id === 'another-users-order').customer_read_at, null);

  const refreshedHistory = await fetch(root, { headers: userHeaders });
  const refreshed = await refreshedHistory.json();
  assert.equal(refreshed.unreadCount, 0);
  assert.equal(refreshed.orders.find((order) => order.status === 'confirmed').isUnread, false);
  assert.equal(refreshed.orders.find((order) => order.status === 'fulfilled').isUnread, false);
});

test('confirming orders atomically consumes stock and rejects later over-capacity confirmations', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const orderEndpoint = `${baseUrl}/api/marketplace/orders`;
  const customerHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(userId)}`,
  };
  const staffHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(agentId)}`,
  };

  const firstRequest = await fetch(orderEndpoint, {
    method: 'POST',
    headers: customerHeaders,
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 8 }),
  });
  const secondRequest = await fetch(orderEndpoint, {
    method: 'POST',
    headers: customerHeaders,
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 8 }),
  });
  assert.equal(firstRequest.status, 201);
  assert.equal(secondRequest.status, 201);
  assert.equal(pool.product.fulfilled_quantity_kg, '0.000');

  const firstOrder = (await firstRequest.json()).order;
  const firstReview = await fetch(
    `${orderEndpoint}/${firstOrder.orderNumber}/review`,
    {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'confirmed' }),
    },
  );
  assert.equal(firstReview.status, 200);
  assert.equal((await firstReview.json()).order.status, 'confirmed');
  assert.equal(pool.product.fulfilled_quantity_kg, '8.000');

  const duplicateReview = await fetch(
    `${orderEndpoint}/${firstOrder.orderNumber}/review`,
    {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'confirmed' }),
    },
  );
  assert.equal(duplicateReview.status, 409);

  const finalRequest = await fetch(orderEndpoint, {
    method: 'POST',
    headers: customerHeaders,
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 4.5 }),
  });
  assert.equal(finalRequest.status, 201);
  const finalOrder = (await finalRequest.json()).order;
  const finalReview = await fetch(
    `${orderEndpoint}/${finalOrder.orderNumber}/review`,
    {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'confirmed' }),
    },
  );
  assert.equal(finalReview.status, 200);
  assert.equal(pool.product.fulfilled_quantity_kg, '12.500');
  assert.equal(pool.product.available, false);

  const secondOrder = (await secondRequest.json()).order;
  const secondReview = await fetch(
    `${orderEndpoint}/${secondOrder.orderNumber}/review`,
    {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'confirmed' }),
    },
  );
  assert.equal(secondReview.status, 409);
  assert.equal(pool.orders[1].status, 'pending');

  const outOfStockRequest = await fetch(orderEndpoint, {
    method: 'POST',
    headers: customerHeaders,
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 0.1 }),
  });
  assert.equal(outOfStockRequest.status, 404);
});

test('rejecting an order requires a reason and does not change stock', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const orderEndpoint = `${baseUrl}/api/marketplace/orders`;
  const request = await fetch(orderEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(userId)}`,
    },
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 2 }),
  });
  const order = (await request.json()).order;
  const reviewUrl = `${orderEndpoint}/${order.orderNumber}/review`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(agentId)}`,
  };

  const missingReason = await fetch(reviewUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ status: 'rejected' }),
  });
  assert.equal(missingReason.status, 400);

  const rejected = await fetch(reviewUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ status: 'rejected', rejectionReason: 'Availability changed' }),
  });
  assert.equal(rejected.status, 200);
  const reviewedOrder = (await rejected.json()).order;
  assert.equal(reviewedOrder.status, 'rejected');
  assert.equal(reviewedOrder.rejectionReason, 'Availability changed');
  assert.equal(pool.product.fulfilled_quantity_kg, '0.000');
});

test('buyers can cancel only their own pending orders without reserving or consuming stock', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const orderEndpoint = `${baseUrl}/api/marketplace/orders`;
  const userHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(userId)}`,
  };
  const request = await fetch(orderEndpoint, {
    method: 'POST',
    headers: userHeaders,
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 2 }),
  });
  assert.equal(request.status, 201);
  const order = (await request.json()).order;
  const cancelUrl = `${orderEndpoint}/${order.orderNumber}/cancel`;

  const guestResponse = await fetch(cancelUrl, { method: 'PUT' });
  assert.equal(guestResponse.status, 401);

  const agentResponse = await fetch(cancelUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenFor(agentId)}` },
  });
  assert.equal(agentResponse.status, 403);

  const otherBuyerResponse = await fetch(cancelUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenFor(otherUserId)}` },
  });
  assert.equal(otherBuyerResponse.status, 404);
  assert.equal(pool.orders[0].status, 'pending');

  const cancelledResponse = await fetch(cancelUrl, {
    method: 'PUT',
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.equal(cancelledResponse.status, 200);
  const cancelledOrder = (await cancelledResponse.json()).order;
  assert.equal(cancelledOrder.status, 'cancelled');
  assert.equal(typeof cancelledOrder.cancelledAt, 'string');
  assert.equal(cancelledOrder.isUnread, false);
  assert.equal(pool.product.fulfilled_quantity_kg, '0.000');

  const duplicateCancellation = await fetch(cancelUrl, {
    method: 'PUT',
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.equal(duplicateCancellation.status, 409);
  assert.equal(pool.auditEvents.filter((event) => event.action === 'marketplace.order.cancelled').length, 1);
});

test('staff can fulfill only confirmed orders and fulfillment is recorded once', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const orderEndpoint = `${baseUrl}/api/marketplace/orders`;
  const userHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(userId)}`,
  };
  const staffHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(agentId)}`,
  };
  const request = await fetch(orderEndpoint, {
    method: 'POST',
    headers: userHeaders,
    body: JSON.stringify({ productCode: product.product_code, quantityKg: 2 }),
  });
  const order = (await request.json()).order;
  const fulfillUrl = `${orderEndpoint}/${order.orderNumber}/fulfill`;

  const guestResponse = await fetch(fulfillUrl, { method: 'PUT' });
  assert.equal(guestResponse.status, 401);

  const customerResponse = await fetch(fulfillUrl, {
    method: 'PUT',
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.equal(customerResponse.status, 403);

  const deniedStaffResponse = await fetch(fulfillUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenFor(deniedAgentId)}` },
  });
  assert.equal(deniedStaffResponse.status, 403);

  const pendingResponse = await fetch(fulfillUrl, {
    method: 'PUT',
    headers: staffHeaders,
  });
  assert.equal(pendingResponse.status, 409);

  const confirmedResponse = await fetch(`${orderEndpoint}/${order.orderNumber}/review`, {
    method: 'PUT',
    headers: staffHeaders,
    body: JSON.stringify({ status: 'confirmed' }),
  });
  assert.equal(confirmedResponse.status, 200);
  assert.equal(pool.product.fulfilled_quantity_kg, '2.000');
  pool.orders[0].customer_read_at = '2026-12-01T13:30:00.000Z';

  const fulfilledResponse = await fetch(fulfillUrl, {
    method: 'PUT',
    headers: staffHeaders,
  });
  assert.equal(fulfilledResponse.status, 200);
  const fulfilledOrder = (await fulfilledResponse.json()).order;
  assert.equal(fulfilledOrder.status, 'fulfilled');
  assert.equal(typeof fulfilledOrder.fulfilledAt, 'string');
  assert.equal(fulfilledOrder.fulfilledByName, 'Marketplace Fulfillment Staff');
  assert.equal(pool.orders[0].customer_read_at, null);
  assert.equal(pool.notifications.length, 2);
  assert.equal(pool.notifications[1].event_type, 'fulfilled');

  const duplicateFulfillment = await fetch(fulfillUrl, {
    method: 'PUT',
    headers: staffHeaders,
  });
  assert.equal(duplicateFulfillment.status, 409);
  assert.equal(pool.product.fulfilled_quantity_kg, '2.000');
});

test('buyers can read and clear only their own persisted Marketplace notifications', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const endpoint = `${baseUrl}/api/marketplace/notifications`;
  const userHeaders = { Authorization: `Bearer ${tokenFor(userId)}` };
  const order = {
    id: 'notification-order',
    buyer_id: userId,
    order_number: 'GOCOFA-ORD-00000031',
    product_name: 'Grade A Cocoa',
  };
  pool.orders.push(order);
  pool.notifications.push(
    {
      id: 'notification-one',
      recipient_id: userId,
      order_id: order.id,
      event_type: 'confirmed',
      created_at: '2026-12-01T13:00:00.000Z',
      read_at: null,
    },
    {
      id: 'notification-other-user',
      recipient_id: otherUserId,
      order_id: order.id,
      event_type: 'rejected',
      created_at: '2026-12-01T13:00:00.000Z',
      read_at: null,
    },
  );

  const guestResponse = await fetch(endpoint);
  assert.equal(guestResponse.status, 401);
  const agentResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${tokenFor(agentId)}` },
  });
  assert.equal(agentResponse.status, 403);

  const inboxResponse = await fetch(endpoint, { headers: userHeaders });
  assert.equal(inboxResponse.status, 200);
  const inbox = await inboxResponse.json();
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.notifications.length, 1);
  assert.equal(inbox.notifications[0].eventType, 'confirmed');
  assert.equal(inbox.notifications[0].isRead, false);

  const markReadResponse = await fetch(`${endpoint}/read`, {
    method: 'PUT',
    headers: userHeaders,
  });
  assert.equal(markReadResponse.status, 200);
  assert.equal((await markReadResponse.json()).unreadCount, 0);
  assert.ok(pool.notifications[0].read_at);
  assert.equal(pool.notifications[1].read_at, null);
});

test('audit logs require permission and validate bounded pagination', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  pool.auditEvents.push({
    actor_user_id: agentId,
    action: 'marketplace.order.confirmed',
    entity_type: 'marketplace_order_request',
    entity_id: 'GOCOFA-ORD-00000031',
    details: { previousStatus: 'pending', status: 'confirmed' },
  });
  const endpoint = `${baseUrl}/api/audit/logs`;
  const guestResponse = await fetch(endpoint);
  assert.equal(guestResponse.status, 401);

  const deniedResponse = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${tokenFor(deniedAgentId)}` },
  });
  assert.equal(deniedResponse.status, 403);

  const invalidPageResponse = await fetch(`${endpoint}?limit=201`, {
    headers: { Authorization: `Bearer ${tokenFor(agentId)}` },
  });
  assert.equal(invalidPageResponse.status, 400);

  const allowedResponse = await fetch(`${endpoint}?limit=10&offset=0`, {
    headers: { Authorization: `Bearer ${tokenFor(agentId)}` },
  });
  assert.equal(allowedResponse.status, 200);
  const payload = await allowedResponse.json();
  assert.equal(payload.limit, 10);
  assert.equal(payload.offset, 0);
  assert.equal(payload.logs[0].action, 'marketplace.order.confirmed');
  assert.deepEqual(payload.logs[0].details, {
    previousStatus: 'pending',
    status: 'confirmed',
  });
  assert.deepEqual(pool.auditEvents[0].details, {
    previousStatus: 'pending',
    status: 'confirmed',
  });
});

test('favorites and cart are private to customer accounts and cart checkout clears items without reserving stock', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const root = `${baseUrl}/api/marketplace`;
  const userHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(userId)}`,
  };
  const agentHeaders = { Authorization: `Bearer ${tokenFor(agentId)}` };

  const deniedFavorites = await fetch(`${root}/favorites`, { headers: agentHeaders });
  assert.equal(deniedFavorites.status, 403);

  const addFavorite = await fetch(`${root}/favorites/${product.product_code}`, {
    method: 'PUT',
    headers: userHeaders,
  });
  assert.equal(addFavorite.status, 204);
  const favorites = await fetch(`${root}/favorites`, {
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.deepEqual((await favorites.json()).favorites, [product.product_code]);

  const addToCart = await fetch(`${root}/cart/${product.product_code}`, {
    method: 'PUT',
    headers: userHeaders,
    body: JSON.stringify({ quantityKg: 2 }),
  });
  assert.equal(addToCart.status, 200);
  const cartResponse = await fetch(`${root}/cart`, {
    headers: { Authorization: userHeaders.Authorization },
  });
  const cart = await cartResponse.json();
  assert.equal(cart.items.length, 1);
  assert.equal(cart.items[0].quantityKg, 2);
  assert.equal(cart.items[0].product.productCode, product.product_code);

  const excessiveCartQuantity = await fetch(`${root}/cart/${product.product_code}`, {
    method: 'PUT',
    headers: userHeaders,
    body: JSON.stringify({ quantityKg: 20 }),
  });
  assert.equal(excessiveCartQuantity.status, 409);

  const checkout = await fetch(`${root}/cart/checkout`, {
    method: 'POST',
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.equal(checkout.status, 201);
  const { orders } = await checkout.json();
  assert.equal(orders.length, 1);
  assert.equal(orders[0].quantityKg, 2);
  assert.equal(orders[0].status, 'pending');
  assert.equal(pool.product.fulfilled_quantity_kg, '0.000');

  const emptyCart = await fetch(`${root}/cart`, {
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.deepEqual((await emptyCart.json()).items, []);

  const removeFavorite = await fetch(`${root}/favorites/${product.product_code}`, {
    method: 'DELETE',
    headers: { Authorization: userHeaders.Authorization },
  });
  assert.equal(removeFavorite.status, 204);
});

test('Marketplace dark-mode preferences are saved per registered account', async (context) => {
  const { baseUrl } = await startServer(context);
  const endpoint = `${baseUrl}/api/marketplace/preferences`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenFor(userId)}`,
  };

  const defaultPreference = await fetch(endpoint, { headers });
  assert.equal((await defaultPreference.json()).theme, 'dark');

  const updatePreference = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ theme: 'light' }),
  });
  assert.equal((await updatePreference.json()).theme, 'light');

  const invalidPreference = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ theme: 'system' }),
  });
  assert.equal(invalidPreference.status, 400);
});
