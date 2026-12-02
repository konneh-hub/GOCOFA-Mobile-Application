import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-bytes';

const { createApp } = await import('../src/app.js');

const adminId = '00000000-0000-4000-8000-000000000091';
const userId = '00000000-0000-4000-8000-000000000092';
const auditLogId = '00000000-0000-4000-8000-000000000093';

function tokenFor(id) {
  return jwt.sign({}, process.env.JWT_SECRET, {
    subject: id,
    issuer: 'gocofa-api',
    audience: 'gocofa-app',
    expiresIn: '1h',
  });
}

function createAuditPool() {
  const entry = {
    id: auditLogId,
    actor_id: adminId,
    actor_role: 'admin',
    actor_name: 'GOCOFA Administrator',
    action: 'notification.created',
    resource: 'notification',
    resource_id: 'notification-123',
    summary: 'A staff member created a notification.',
    before_data: null,
    after_data: { type: 'operations.announcement' },
    metadata: { recipientRole: 'agent' },
    ip_address: '127.0.0.1',
    user_agent: 'Audit test',
    request_id: null,
    created_at: '2026-12-02T10:00:00.000Z',
  };

  return {
    async query(sql, values = []) {
      if (sql.includes('permissions.resource = $2')) {
        const allowed = values[0] === adminId;
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes('COUNT(*)::INTEGER AS total')) {
        return { rows: [{ total: 1 }] };
      }
      if (sql.includes('WHERE audit_logs.id = $1')) {
        return {
          rowCount: values[0] === auditLogId ? 1 : 0,
          rows: values[0] === auditLogId ? [entry] : [],
        };
      }
      if (sql.includes('FROM audit_logs')) {
        return { rows: [entry] };
      }
      throw new Error(`Unexpected audit query: ${sql}`);
    },
  };
}

async function startServer(context) {
  const server = createApp(createAuditPool()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

test('audit log queries require authentication and audit read permission', async (context) => {
  const baseUrl = await startServer(context);

  const guest = await fetch(`${baseUrl}/api/audit-logs`);
  assert.equal(guest.status, 401);

  const forbidden = await fetch(`${baseUrl}/api/audit-logs`, {
    headers: { Authorization: `Bearer ${tokenFor(userId)}` },
  });
  assert.equal(forbidden.status, 403);

  const response = await fetch(`${baseUrl}/api/audit-logs?action=notification.created&page=1&pageSize=10`, {
    headers: { Authorization: `Bearer ${tokenFor(adminId)}` },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.auditLogs[0].id, auditLogId);
  assert.equal(body.pagination.total, 1);
});

test('audit log detail is permission protected and validates identifiers', async (context) => {
  const baseUrl = await startServer(context);
  const headers = { Authorization: `Bearer ${tokenFor(adminId)}` };

  const invalid = await fetch(`${baseUrl}/api/audit-logs/not-a-uuid`, { headers });
  assert.equal(invalid.status, 400);

  const detail = await fetch(`${baseUrl}/api/audit-logs/${auditLogId}`, { headers });
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).auditLog.action, 'notification.created');
});
