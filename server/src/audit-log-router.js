import { Router } from 'express';

import { requireAuth, requirePermission } from './middleware/auth.js';

const router = Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const identifierPattern = /^[a-z][a-z0-9_.-]{1,79}$/;

function parseFilters(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 25 : Number(query.pageSize);

  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    return { error: 'page must be positive and pageSize must be between 1 and 100.' };
  }

  const filters = { page, pageSize, offset: (page - 1) * pageSize };
  for (const key of ['action', 'resource']) {
    if (query[key] !== undefined) {
      if (typeof query[key] !== 'string' || !identifierPattern.test(query[key])) {
        return { error: `${key} must be a valid lowercase identifier.` };
      }
      filters[key] = query[key];
    }
  }

  if (query.actorId !== undefined) {
    if (typeof query.actorId !== 'string' || !uuidPattern.test(query.actorId)) {
      return { error: 'actorId must be a valid UUID.' };
    }
    filters.actorId = query.actorId;
  }

  for (const key of ['from', 'to']) {
    if (query[key] !== undefined) {
      if (typeof query[key] !== 'string' || Number.isNaN(Date.parse(query[key]))) {
        return { error: `${key} must be a valid date.` };
      }
      filters[key] = new Date(query[key]).toISOString();
    }
  }

  if (filters.from && filters.to && filters.from > filters.to) {
    return { error: 'from must be earlier than or equal to to.' };
  }

  return { value: filters };
}

function buildWhere(filters) {
  const conditions = [];
  const values = [];

  for (const [key, column] of [
    ['action', 'audit_logs.action'],
    ['resource', 'audit_logs.resource'],
    ['actorId', 'audit_logs.actor_id'],
  ]) {
    if (filters[key] !== undefined) {
      values.push(filters[key]);
      conditions.push(`${column} = $${values.length}`);
    }
  }

  if (filters.from) {
    values.push(filters.from);
    conditions.push(`audit_logs.created_at >= $${values.length}::timestamptz`);
  }
  if (filters.to) {
    values.push(filters.to);
    conditions.push(`audit_logs.created_at <= $${values.length}::timestamptz`);
  }

  return {
    clause: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    values,
  };
}

router.use(requireAuth, requirePermission('module_notifications_audit_logs', 'read'));

router.get('/', async (request, response) => {
  const parsed = parseFilters(request.query);
  if (parsed.error) {
    return response.status(400).json({ error: parsed.error });
  }

  const filters = parsed.value;
  const { clause, values } = buildWhere(filters);
  const pool = request.app.locals.pool;

  const countResult = await pool.query(
    `SELECT COUNT(*)::INTEGER AS total
     FROM audit_logs
     ${clause}`,
    values,
  );

  const listResult = await pool.query(
    `SELECT audit_logs.id, audit_logs.actor_id, audit_logs.actor_role,
            users.full_name AS actor_name, audit_logs.action, audit_logs.resource,
            audit_logs.resource_id, audit_logs.summary, audit_logs.before_data,
            audit_logs.after_data, audit_logs.metadata, audit_logs.ip_address,
            audit_logs.user_agent, audit_logs.request_id, audit_logs.created_at
     FROM audit_logs
     LEFT JOIN users ON users.id = audit_logs.actor_id
     ${clause}
     ORDER BY audit_logs.created_at DESC, audit_logs.id DESC
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, filters.pageSize, filters.offset],
  );

  const total = Number(countResult.rows[0].total);
  return response.json({
    auditLogs: listResult.rows.map((entry) => ({
      id: entry.id,
      actor: entry.actor_id
        ? { id: entry.actor_id, name: entry.actor_name, role: entry.actor_role }
        : null,
      action: entry.action,
      resource: entry.resource,
      resourceId: entry.resource_id,
      summary: entry.summary,
      beforeData: entry.before_data,
      afterData: entry.after_data,
      metadata: entry.metadata,
      ipAddress: entry.ip_address,
      userAgent: entry.user_agent,
      requestId: entry.request_id,
      createdAt: entry.created_at,
    })),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.ceil(total / filters.pageSize),
    },
  });
});

router.get('/:auditLogId', async (request, response) => {
  if (!uuidPattern.test(request.params.auditLogId)) {
    return response.status(400).json({ error: 'auditLogId must be a valid UUID.' });
  }

  const result = await request.app.locals.pool.query(
    `SELECT audit_logs.id, audit_logs.actor_id, audit_logs.actor_role,
            users.full_name AS actor_name, audit_logs.action, audit_logs.resource,
            audit_logs.resource_id, audit_logs.summary, audit_logs.before_data,
            audit_logs.after_data, audit_logs.metadata, audit_logs.ip_address,
            audit_logs.user_agent, audit_logs.request_id, audit_logs.created_at
     FROM audit_logs
     LEFT JOIN users ON users.id = audit_logs.actor_id
     WHERE audit_logs.id = $1`,
    [request.params.auditLogId],
  );

  if (result.rowCount === 0) {
    return response.status(404).json({ error: 'Audit log entry not found.' });
  }

  const entry = result.rows[0];
  return response.json({
    auditLog: {
      id: entry.id,
      actor: entry.actor_id
        ? { id: entry.actor_id, name: entry.actor_name, role: entry.actor_role }
        : null,
      action: entry.action,
      resource: entry.resource,
      resourceId: entry.resource_id,
      summary: entry.summary,
      beforeData: entry.before_data,
      afterData: entry.after_data,
      metadata: entry.metadata,
      ipAddress: entry.ip_address,
      userAgent: entry.user_agent,
      requestId: entry.request_id,
      createdAt: entry.created_at,
    },
  });
});

export default router;
