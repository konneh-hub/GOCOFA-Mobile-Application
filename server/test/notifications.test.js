import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-bytes';

const { createApp } = await import('../src/app.js');

const adminId = '00000000-0000-4000-8000-000000000081';
const userId = '00000000-0000-4000-8000-000000000082';
const notificationId = '00000000-0000-4000-8000-000000000083';

function tokenFor(id) {
  return jwt.sign({}, process.env.JWT_SECRET, {
    subject: id,
    issuer: 'gocofa-api',
    audience: 'gocofa-app',
    expiresIn: '1h',
  });
}

function createNotificationPool() {
  const notification = {
    id: notificationId,
    type: 'marketplace.order_confirmed',
    title: 'Order confirmed',
    message: 'Your Marketplace order was confirmed.',
    data: { orderNumber: 'GOCOFA-ORD-00000001' },
    created_at: '2026-12-01T12:00:00.000Z',
    read_at: null,
  };
  let read = false;
  let deleted = false;

  return {
    async query(sql, values = []) {
      if (sql.includes('permissions.resource = $2')) {
        const allowed = values[0] === adminId;
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes('COUNT(*)::INTEGER AS unread_count')) {
        return { rows: [{ unread_count: read || deleted ? 0 : 1 }] };
      }
      if (sql.includes('COUNT(*)::INTEGER AS total')) {
        return { rows: [{ total: deleted ? 0 : 1 }] };
      }
      if (sql.includes('FROM notification_recipients AS recipients')) {
        return {
          rows: deleted
            ? []
            : [{
                ...notification,
                read_at: read ? '2026-12-01T13:00:00.000Z' : null,
              }],
        };
      }
      if (sql.includes('SET read_at = NOW()')) {
        const updatedCount = read || deleted ? 0 : 1;
        read = true;
        return { rowCount: updatedCount, rows: [] };
      }
      if (sql.includes('SET read_at = COALESCE(read_at, NOW())')) {
        if (values[0] !== notificationId || values[1] !== userId || deleted) {
          return { rowCount: 0, rows: [] };
        }
        read = true;
        return { rowCount: 1, rows: [{ read_at: '2026-12-01T13:00:00.000Z' }] };
      }
      if (sql.includes('SET deleted_at = NOW()')) {
        if (values[0] !== notificationId || values[1] !== userId || deleted) {
          return { rowCount: 0, rows: [] };
        }
        deleted = true;
        return { rowCount: 1, rows: [{ id: notificationId }] };
      }
      throw new Error(`Unexpected notification query: ${sql}`);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
            return { rows: [] };
          }
          if (sql.includes('INSERT INTO notifications')) {
            return { rowCount: 1, rows: [{ id: notificationId }] };
          }
          if (sql.includes('FROM users') && sql.includes('roles.name = $1')) {
            return { rowCount: 1, rows: [{ id: userId }] };
          }
          if (sql.includes('INSERT INTO notification_recipients')) {
            return { rowCount: values[1].length, rows: [] };
          }
          throw new Error(`Unexpected notification transaction query: ${sql}`);
        },
        release() {},
      };
    },
  };
}

async function startServer(context) {
  const server = createApp(createNotificationPool()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

test('notification inbox requires authentication and returns only the signed-in user inbox', async (context) => {
  const baseUrl = await startServer(context);
  const guestResponse = await fetch(`${baseUrl}/api/notifications`);
  assert.equal(guestResponse.status, 401);

  const response = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${tokenFor(userId)}` },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.notifications.length, 1);
  assert.equal(body.notifications[0].id, notificationId);
  assert.equal(body.notifications[0].isRead, false);
  assert.equal(body.pagination.total, 1);

  const detailResponse = await fetch(
    `${baseUrl}/api/notifications/${notificationId}`,
    {
      headers: { Authorization: `Bearer ${tokenFor(userId)}` },
    },
  );
  assert.equal(detailResponse.status, 200);
  assert.equal((await detailResponse.json()).notification.id, notificationId);
});

test('users can read, clear and delete only their own notification records', async (context) => {
  const baseUrl = await startServer(context);
  const headers = { Authorization: `Bearer ${tokenFor(userId)}` };

  const unreadResponse = await fetch(`${baseUrl}/api/notifications/unread-count`, { headers });
  assert.deepEqual(await unreadResponse.json(), { unreadCount: 1 });

  const readResponse = await fetch(`${baseUrl}/api/notifications/${notificationId}/read`, {
    method: 'PUT',
    headers,
  });
  assert.equal(readResponse.status, 200);

  const readAllResponse = await fetch(`${baseUrl}/api/notifications/read-all`, {
    method: 'PUT',
    headers,
  });
  assert.equal(readAllResponse.status, 200);

  const deleteResponse = await fetch(`${baseUrl}/api/notifications/${notificationId}`, {
    method: 'DELETE',
    headers,
  });
  assert.equal(deleteResponse.status, 204);
});

test('manual notifications require create permission and validate the recipient target', async (context) => {
  const baseUrl = await startServer(context);
  const endpoint = `${baseUrl}/api/notifications`;
  const payload = {
    type: 'operations.announcement',
    title: 'Operations update',
    message: 'Please review the updated cocoa collection schedule.',
    recipientRole: 'agent',
    data: { area: 'Kono' },
  };

  const forbiddenResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(userId)}`,
    },
    body: JSON.stringify(payload),
  });
  assert.equal(forbiddenResponse.status, 403);

  const invalidTargetResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(adminId)}`,
    },
    body: JSON.stringify({ ...payload, recipientRole: 'administrator' }),
  });
  assert.equal(invalidTargetResponse.status, 400);

  const createdResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenFor(adminId)}`,
    },
    body: JSON.stringify(payload),
  });
  assert.equal(createdResponse.status, 201);
  assert.deepEqual(await createdResponse.json(), {
    notificationId,
    recipientCount: 1,
  });
});
