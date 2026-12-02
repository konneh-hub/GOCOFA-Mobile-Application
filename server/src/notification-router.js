import { Router } from 'express';

import { requireAuth, requirePermission } from './middleware/auth.js';
import { createNotification } from './notification-service.js';
import { writeAuditLog } from './audit-log-service.js';

const router = Router();
const notificationResource = 'module_notifications_audit_logs';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedRecipientRoles = new Set(['user', 'agent', 'field_officer']);

function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 25 : Number(query.pageSize);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    return null;
  }
  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
  };
}

function parseCreateInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'A valid request body is required.' };
  }

  const { type, title, message, data = {}, recipientUserId, recipientRole } = body;
  if (
    typeof type !== 'string' ||
    !/^[a-z][a-z0-9_.-]{1,59}$/.test(type)
  ) {
    return { error: 'type must be a valid lowercase notification identifier.' };
  }
  if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 160) {
    return { error: 'title must contain 1 to 160 characters.' };
  }
  if (
    typeof message !== 'string' ||
    message.trim().length < 1 ||
    message.trim().length > 1000
  ) {
    return { error: 'message must contain 1 to 1000 characters.' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { error: 'data must be a JSON object.' };
  }
  if (JSON.stringify(data).length > 8000) {
    return { error: 'data cannot exceed 8000 characters.' };
  }

  const hasUser = recipientUserId !== undefined;
  const hasRole = recipientRole !== undefined;
  if (hasUser === hasRole) {
    return { error: 'Provide exactly one of recipientUserId or recipientRole.' };
  }
  if (hasUser && (typeof recipientUserId !== 'string' || !uuidPattern.test(recipientUserId))) {
    return { error: 'recipientUserId must be a valid UUID.' };
  }
  if (hasRole && !allowedRecipientRoles.has(recipientRole)) {
    return { error: 'recipientRole must be user, agent, or field_officer.' };
  }

  return {
    value: {
      type,
      title: title.trim(),
      message: message.trim(),
      data,
      recipientUserId: hasUser ? recipientUserId : null,
      recipientRole: hasRole ? recipientRole : null,
    },
  };
}

router.use(requireAuth);

router.get('/unread-count', async (request, response) => {
  const result = await request.app.locals.pool.query(
    `SELECT COUNT(*)::INTEGER AS unread_count
     FROM notification_recipients
     WHERE user_id = $1
       AND read_at IS NULL
       AND deleted_at IS NULL`,
    [request.auth.userId],
  );
  return response.json({ unreadCount: Number(result.rows[0].unread_count) });
});

router.get('/', async (request, response) => {
  const pagination = parsePagination(request.query);
  if (!pagination) {
    return response.status(400).json({
      error: 'page must be positive and pageSize must be between 1 and 100.',
    });
  }

  const unreadOnly = request.query.unreadOnly === 'true';
  if (
    request.query.unreadOnly !== undefined &&
    !['true', 'false'].includes(request.query.unreadOnly)
  ) {
    return response.status(400).json({ error: 'unreadOnly must be true or false.' });
  }

  const values = [request.auth.userId];
  const unreadFilter = unreadOnly ? 'AND recipients.read_at IS NULL' : '';
  const countResult = await request.app.locals.pool.query(
    `SELECT COUNT(*)::INTEGER AS total
     FROM notification_recipients AS recipients
     WHERE recipients.user_id = $1
       AND recipients.deleted_at IS NULL
       ${unreadFilter}`,
    values,
  );
  const listResult = await request.app.locals.pool.query(
    `SELECT notifications.id, notifications.type, notifications.title,
            notifications.message, notifications.data,
            notifications.created_at, recipients.read_at
     FROM notification_recipients AS recipients
     JOIN notifications ON notifications.id = recipients.notification_id
     WHERE recipients.user_id = $1
       AND recipients.deleted_at IS NULL
       ${unreadFilter}
     ORDER BY notifications.created_at DESC, notifications.id DESC
     LIMIT $2 OFFSET $3`,
    [request.auth.userId, pagination.pageSize, pagination.offset],
  );

  const total = Number(countResult.rows[0].total);
  return response.json({
    notifications: listResult.rows.map((notification) => ({
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      data: notification.data,
      isRead: notification.read_at !== null,
      readAt: notification.read_at,
      createdAt: notification.created_at,
    })),
    pagination: {
      page: pagination.page,
      pageSize: pagination.pageSize,
      total,
      totalPages: Math.ceil(total / pagination.pageSize),
    },
  });
});

router.put('/read-all', async (request, response) => {
  const result = await request.app.locals.pool.query(
    `UPDATE notification_recipients
     SET read_at = NOW()
     WHERE user_id = $1
       AND read_at IS NULL
       AND deleted_at IS NULL`,
    [request.auth.userId],
  );
  return response.json({ updatedCount: result.rowCount, unreadCount: 0 });
});

router.post(
  '/',
  requirePermission(notificationResource, 'create'),
  async (request, response) => {
    const parsed = parseCreateInput(request.body);
    if (parsed.error) {
      return response.status(400).json({ error: parsed.error });
    }

    const client = await request.app.locals.pool.connect();
    try {
      await client.query('BEGIN');
      const created = await createNotification(client, {
        ...parsed.value,
        createdBy: request.auth.userId,
      });
      await writeAuditLog(client, {
        actorId: request.auth.userId,
        action: 'notification.created',
        resource: 'notification',
        resourceId: created.id,
        summary: 'A staff member created a notification.',
        afterData: {
          type: parsed.value.type,
          title: parsed.value.title,
          recipientCount: created.recipientCount,
        },
        metadata: {
          recipientUserId: parsed.value.recipientUserId,
          recipientRole: parsed.value.recipientRole,
        },
        ipAddress: request.ip,
        userAgent: request.get('user-agent'),
        requestId: request.id ?? null,
      });
      await client.query('COMMIT');
      return response.status(201).json({
        notificationId: created.id,
        recipientCount: created.recipientCount,
      });
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23503' || error.code === 'RECIPIENT_NOT_FOUND') {
        return response.status(404).json({ error: 'The selected recipient does not exist.' });
      }
      if (error.code === 'ROLE_RECIPIENTS_NOT_FOUND') {
        return response.status(409).json({
          error: 'No users are currently assigned to the selected role.',
        });
      }
      throw error;
    } finally {
      client.release();
    }
  },
);

router.put('/:notificationId/read', async (request, response) => {
  if (!uuidPattern.test(request.params.notificationId)) {
    return response.status(400).json({ error: 'notificationId must be a valid UUID.' });
  }
  const result = await request.app.locals.pool.query(
    `UPDATE notification_recipients
     SET read_at = COALESCE(read_at, NOW())
     WHERE notification_id = $1
       AND user_id = $2
       AND deleted_at IS NULL
     RETURNING read_at`,
    [request.params.notificationId, request.auth.userId],
  );
  if (result.rowCount === 0) {
    return response.status(404).json({ error: 'Notification not found.' });
  }
  return response.json({ notificationId: request.params.notificationId, readAt: result.rows[0].read_at });
});

router.delete('/:notificationId', async (request, response) => {
  if (!uuidPattern.test(request.params.notificationId)) {
    return response.status(400).json({ error: 'notificationId must be a valid UUID.' });
  }
  const result = await request.app.locals.pool.query(
    `UPDATE notification_recipients
     SET deleted_at = NOW()
     WHERE notification_id = $1
       AND user_id = $2
       AND deleted_at IS NULL
     RETURNING id`,
    [request.params.notificationId, request.auth.userId],
  );
  if (result.rowCount === 0) {
    return response.status(404).json({ error: 'Notification not found.' });
  }
  return response.status(204).end();
});

router.get('/:notificationId', async (request, response) => {
  if (!uuidPattern.test(request.params.notificationId)) {
    return response.status(400).json({ error: 'notificationId must be a valid UUID.' });
  }

  const result = await request.app.locals.pool.query(
    `SELECT notifications.id, notifications.type, notifications.title,
            notifications.message, notifications.data,
            notifications.created_at, recipients.read_at
     FROM notification_recipients AS recipients
     JOIN notifications ON notifications.id = recipients.notification_id
     WHERE recipients.notification_id = $1
       AND recipients.user_id = $2
       AND recipients.deleted_at IS NULL`,
    [request.params.notificationId, request.auth.userId],
  );

  if (result.rowCount === 0) {
    return response.status(404).json({ error: 'Notification not found.' });
  }

  const notification = result.rows[0];
  return response.json({
    notification: {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      data: notification.data,
      isRead: notification.read_at !== null,
      readAt: notification.read_at,
      createdAt: notification.created_at,
    },
  });
});

export default router;
