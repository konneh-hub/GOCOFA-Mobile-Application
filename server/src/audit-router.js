import { Router } from 'express';

import { cacheResponse } from './cache.js';
import { requireAuth, requirePermission } from './middleware/auth.js';

const router = Router();
const auditResource = 'module_notifications_audit_logs';

router.get(
  '/logs',
  requireAuth,
  requirePermission(auditResource, 'read'),
  cacheResponse(),
  async (request, response) => {
    const limitValue = request.query.limit ?? '50';
    const offsetValue = request.query.offset ?? '0';
    if (
      typeof limitValue !== 'string' ||
      !/^\d+$/.test(limitValue) ||
      Number(limitValue) < 1 ||
      Number(limitValue) > 200 ||
      typeof offsetValue !== 'string' ||
      !/^\d+$/.test(offsetValue) ||
      Number(offsetValue) > 1000000
    ) {
      return response.status(400).json({
        error: 'limit must be 1–200 and offset must be a non-negative integer.',
      });
    }

    const result = await request.app.locals.pool.query(
      `SELECT logs.id, logs.actor_user_id, actors.full_name AS actor_name,
              logs.action, logs.entity_type, logs.entity_id, logs.details,
              logs.created_at
       FROM audit_logs AS logs
       LEFT JOIN users AS actors ON actors.id = logs.actor_user_id
       ORDER BY logs.created_at DESC, logs.id DESC
       LIMIT $1 OFFSET $2`,
      [Number(limitValue), Number(offsetValue)],
    );
    return response.json({
      logs: result.rows.map((row) => ({
        id: row.id,
        actorUserId: row.actor_user_id,
        actorName: row.actor_name,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        details: row.details,
        createdAt: row.created_at,
      })),
      limit: Number(limitValue),
      offset: Number(offsetValue),
    });
  },
);

export default router;
