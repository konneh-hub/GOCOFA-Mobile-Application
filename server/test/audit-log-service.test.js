import assert from 'node:assert/strict';
import test from 'node:test';

import { writeAuditLog } from '../src/audit-log-service.js';

test('audit writer stores sanitized snapshots and request metadata', async () => {
  let captured;
  const client = {
    async query(sql, values) {
      captured = { sql, values };
      return { rows: [{ id: 'audit-entry-id', created_at: '2026-12-02T10:00:00.000Z' }] };
    },
  };

  const result = await writeAuditLog(client, {
    actorId: '00000000-0000-4000-8000-000000000001',
    action: 'user.updated',
    resource: 'user',
    resourceId: '00000000-0000-4000-8000-000000000002',
    summary: 'A user profile was updated.',
    beforeData: { fullName: 'Old Name', passwordHash: 'must-not-be-stored' },
    afterData: { fullName: 'New Name', accessToken: 'must-not-be-stored' },
    metadata: { source: 'admin-dashboard', authorization: 'Bearer secret' },
    ipAddress: '127.0.0.1',
    userAgent: 'Audit test',
    requestId: 'request-123',
  });

  assert.equal(result.id, 'audit-entry-id');
  assert.match(captured.sql, /INSERT INTO audit_logs/);
  assert.deepEqual(JSON.parse(captured.values[6]), {
    fullName: 'Old Name',
    passwordHash: '[REDACTED]',
  });
  assert.deepEqual(JSON.parse(captured.values[7]), {
    fullName: 'New Name',
    accessToken: '[REDACTED]',
  });
  assert.deepEqual(JSON.parse(captured.values[8]), {
    source: 'admin-dashboard',
    authorization: '[REDACTED]',
  });
});

test('audit writer rejects invalid identifiers, snapshots and metadata', async () => {
  const client = { async query() { throw new Error('Query should not run.'); } };

  await assert.rejects(
    writeAuditLog(client, {
      action: 'Invalid Action',
      resource: 'user',
      summary: 'A valid summary.',
    }),
    /valid audit action/,
  );

  await assert.rejects(
    writeAuditLog(client, {
      action: 'user.updated',
      resource: 'user',
      summary: 'A valid summary.',
      afterData: ['not', 'an', 'object'],
    }),
    /JSON objects/,
  );

  await assert.rejects(
    writeAuditLog(client, {
      action: 'user.updated',
      resource: 'user',
      summary: 'A valid summary.',
      metadata: [],
    }),
    /metadata must be a JSON object/,
  );
});
