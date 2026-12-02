import { Router } from 'express';

import { config } from './config.js';
import { writeAuditLog } from './audit-log-service.js';
import { cacheResponse } from './cache.js';
import {
  requireAdmin,
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from './middleware/auth.js';
import {
  isValidUuid,
  parseFarmerInput,
  parseFarmerReviewInput,
  ValidationError,
} from './validation.js';

const router = Router();
const moduleResource = 'module_farmer_management';

router.use(requireAuth);

router.get(
  '/provinces',
  requireAnyPermission(moduleResource, ['read', 'create']),
  cacheResponse(),
  async (request, response) => {
  const result = await request.app.locals.pool.query(
    'SELECT id, name FROM provinces ORDER BY sort_order, name',
  );
  return response.json({
    provinces: result.rows.map((province) => ({
      id: province.id,
      name: province.name,
    })),
    },
  );
});

router.get(
  '/provinces/:provinceId/chiefdoms',
  requireAnyPermission(moduleResource, ['read', 'create']),
  cacheResponse(),
  async (request, response) => {
    const provinceId = Number(request.params.provinceId);
    if (!Number.isSafeInteger(provinceId) || provinceId < 1) {
      return response.status(400).json({ error: 'provinceId must be a positive integer.' });
    }

    const result = await request.app.locals.pool.query(
      `SELECT id, province_id, name
       FROM chiefdoms
       WHERE province_id = $1
       ORDER BY name`,
      [provinceId],
    );
    return response.json({
      chiefdoms: result.rows.map((chiefdom) => ({
        id: chiefdom.id,
        provinceId: chiefdom.province_id,
        name: chiefdom.name,
      })),
    });
  },
);

router.get('/', requirePermission(moduleResource, 'read'), cacheResponse(), async (request, response) => {
  const result = await request.app.locals.pool.query(
    `SELECT farmers.id, farmers.full_name, farmers.phone_number,
            farmers.district, farmers.community, farmers.profile_photo_url,
            farmers.profile_photo_public_id, farmers.cooperative_name,
            farmers.created_at, farmers.updated_at, farmers.verification_status,
            CASE WHEN EXISTS (
              SELECT 1
              FROM users AS viewer
              JOIN roles AS viewer_role ON viewer_role.id = viewer.role_id
              WHERE viewer.id = $1
                AND (
                  viewer_role.name = 'admin'
                  OR EXISTS (
                    SELECT 1
                    FROM role_permissions AS viewer_role_permission
                    JOIN permissions AS viewer_permission
                      ON viewer_permission.id = viewer_role_permission.permission_id
                    WHERE viewer_role_permission.role_id = viewer_role.id
                      AND viewer_permission.resource = 'module_farmer_management'
                      AND viewer_permission.action = 'create'
                  )
                )
            ) THEN farmers.rejection_reason ELSE NULL END AS rejection_reason,
            provinces.id AS province_id,
            provinces.name AS province_name, chiefdoms.id AS chiefdom_id,
            chiefdoms.name AS chiefdom_name
     FROM farmers
     JOIN provinces ON provinces.id = farmers.province_id
     JOIN chiefdoms
       ON chiefdoms.id = farmers.chiefdom_id
      AND chiefdoms.province_id = farmers.province_id
     ORDER BY farmers.created_at DESC
     LIMIT 200`,
    [request.auth.userId],
  );
  return response.json({ farmers: result.rows.map(toFarmerResponse) });
});

router.put('/:farmerId/review', requireAdmin, async (request, response) => {
  if (!isValidUuid(request.params.farmerId)) {
    return response.status(400).json({ error: 'farmerId must be a valid UUID.' });
  }

  let input;
  try {
    input = parseFarmerReviewInput(request.body);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id, verification_status FROM farmers WHERE id = $1 FOR UPDATE',
      [request.params.farmerId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }

    const result = await client.query(
      `WITH updated AS (
         UPDATE farmers
         SET verification_status = $2,
             rejection_reason = $3,
             reviewed_by = $4,
             reviewed_at = NOW()
         WHERE id = $1
         RETURNING id, full_name, phone_number, province_id, chiefdom_id, community,
                   district, profile_photo_url, profile_photo_public_id, cooperative_name,
                   created_at, updated_at, verification_status, rejection_reason
       )
       SELECT updated.*, provinces.name AS province_name, chiefdoms.name AS chiefdom_name
       FROM updated
       JOIN provinces ON provinces.id = updated.province_id
       JOIN chiefdoms
         ON chiefdoms.id = updated.chiefdom_id
        AND chiefdoms.province_id = updated.province_id`,
      [request.params.farmerId, input.status, input.rejectionReason, request.auth.userId],
    );

    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: `farmer.${input.status}`,
      resource: 'farmer',
      resourceId: request.params.farmerId,
      summary: input.status === 'verified' ? 'A farmer was verified.' : 'A farmer was rejected.',
      beforeData: { verificationStatus: existing.rows[0].verification_status },
      afterData: { verificationStatus: input.status, rejectionReason: input.rejectionReason },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    await client.query('COMMIT');
    return response.json({ farmer: toFarmerResponse(result.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.post('/', requirePermission(moduleResource, 'create'), async (request, response) => {
  let input;
  try {
    input = parseFarmerInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
    `WITH selected AS (
       SELECT provinces.id AS province_id, chiefdoms.id AS chiefdom_id
       FROM provinces
       JOIN chiefdoms ON chiefdoms.province_id = provinces.id
       WHERE provinces.id = $3 AND chiefdoms.id = $4
     ),
     inserted AS (
       INSERT INTO farmers (
         full_name, phone_number, province_id, chiefdom_id, district, community,
         profile_photo_url, profile_photo_public_id, cooperative_name, registered_by
       )
       SELECT $1, $2, selected.province_id, selected.chiefdom_id, $5, $6, $7, $8, $9, $10
       FROM selected
       RETURNING id, full_name, phone_number, province_id, chiefdom_id, district, community,
                 profile_photo_url, profile_photo_public_id, cooperative_name,
                 created_at, updated_at, verification_status, rejection_reason
     )
     SELECT inserted.*, provinces.name AS province_name, chiefdoms.name AS chiefdom_name
     FROM inserted
     JOIN provinces ON provinces.id = inserted.province_id
     JOIN chiefdoms
       ON chiefdoms.id = inserted.chiefdom_id
      AND chiefdoms.province_id = inserted.province_id`,
    [
      input.fullName,
      input.phoneNumber,
      input.provinceId,
      input.chiefdomId,
      input.district,
      input.community,
      input.profilePhotoUrl,
      input.profilePhotoPublicId,
      input.cooperativeName,
      request.auth.userId,
    ],
  );

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(400).json({
        error: 'The selected chiefdom does not belong to the selected province.',
      });
    }
    const farmer = result.rows[0];
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'farmer.created',
      resource: 'farmer',
      resourceId: farmer.id,
      summary: 'A farmer registration was created.',
      afterData: {
        fullName: input.fullName,
        phoneNumber: input.phoneNumber,
        provinceId: input.provinceId,
        chiefdomId: input.chiefdomId,
        district: input.district,
        community: input.community,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    await client.query('COMMIT');
    return response.status(201).json({ farmer: toFarmerResponse(farmer) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.put('/:farmerId', requirePermission(moduleResource, 'update'), async (request, response) => {
  if (!isValidUuid(request.params.farmerId)) {
    return response.status(400).json({ error: 'farmerId must be a valid UUID.' });
  }

  let input;
  try {
    input = parseFarmerInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const previous = await client.query(
      'SELECT id, full_name, phone_number, verification_status FROM farmers WHERE id = $1 FOR UPDATE',
      [request.params.farmerId],
    );
    if (previous.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }
    const result = await client.query(
    `WITH selected AS (
       SELECT provinces.id AS province_id, chiefdoms.id AS chiefdom_id
       FROM provinces
       JOIN chiefdoms ON chiefdoms.province_id = provinces.id
       WHERE provinces.id = $4 AND chiefdoms.id = $5
     ),
     updated AS (
       UPDATE farmers
       SET full_name = $2,
           phone_number = $3,
           province_id = selected.province_id,
           chiefdom_id = selected.chiefdom_id,
           district = $6,
           community = $7,
           profile_photo_url = $8,
           profile_photo_public_id = $9,
           cooperative_name = $10,
           verification_status = 'pending',
           rejection_reason = NULL,
           reviewed_by = NULL,
           reviewed_at = NULL
       FROM selected
       WHERE farmers.id = $1
       RETURNING farmers.id, farmers.full_name, farmers.phone_number, farmers.province_id,
                 farmers.chiefdom_id, farmers.district, farmers.community, farmers.profile_photo_url,
                 farmers.profile_photo_public_id, farmers.cooperative_name,
                 farmers.created_at, farmers.updated_at,
                 farmers.verification_status, farmers.rejection_reason
     )
     SELECT updated.*, provinces.name AS province_name, chiefdoms.name AS chiefdom_name
     FROM updated
     JOIN provinces ON provinces.id = updated.province_id
     JOIN chiefdoms
       ON chiefdoms.id = updated.chiefdom_id
      AND chiefdoms.province_id = updated.province_id`,
    [
      request.params.farmerId,
      input.fullName,
      input.phoneNumber,
      input.provinceId,
      input.chiefdomId,
      input.district,
      input.community,
      input.profilePhotoUrl,
      input.profilePhotoPublicId,
      input.cooperativeName,
    ],
  );
    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(400).json({
        error: 'The selected chiefdom does not belong to the selected province.',
      });
    }
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'farmer.updated',
      resource: 'farmer',
      resourceId: request.params.farmerId,
      summary: 'A farmer registration was updated and returned to pending review.',
      beforeData: {
        fullName: previous.rows[0].full_name,
        phoneNumber: previous.rows[0].phone_number,
        verificationStatus: previous.rows[0].verification_status,
      },
      afterData: {
        fullName: input.fullName,
        phoneNumber: input.phoneNumber,
        provinceId: input.provinceId,
        chiefdomId: input.chiefdomId,
        district: input.district,
        community: input.community,
        verificationStatus: 'pending',
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    await client.query('COMMIT');
    return response.json({ farmer: toFarmerResponse(result.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.delete('/:farmerId', requirePermission(moduleResource, 'delete'), async (request, response) => {
  if (!isValidUuid(request.params.farmerId)) {
    return response.status(400).json({ error: 'farmerId must be a valid UUID.' });
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id, full_name, verification_status FROM farmers WHERE id = $1 FOR UPDATE',
      [request.params.farmerId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }

    await client.query('DELETE FROM farmers WHERE id = $1', [request.params.farmerId]);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'farmer.deleted',
      resource: 'farmer',
      resourceId: request.params.farmerId,
      summary: 'A farmer record was deleted.',
      beforeData: {
        fullName: existing.rows[0].full_name,
        verificationStatus: existing.rows[0].verification_status,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    await client.query('COMMIT');
    return response.json({ deletedFarmerId: request.params.farmerId });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

function toFarmerResponse(farmer) {
  return {
    id: farmer.id,
    fullName: farmer.full_name,
    phoneNumber: farmer.phone_number,
    provinceId: farmer.province_id,
    provinceName: farmer.province_name,
    chiefdomId: farmer.chiefdom_id,
    chiefdomName: farmer.chiefdom_name,
    district: farmer.district,
    community: farmer.community,
    profilePhotoUrl: farmer.profile_photo_url,
    profilePhotoPublicId: farmer.profile_photo_public_id,
    cooperativeName: farmer.cooperative_name,
    createdAt: farmer.created_at,
    updatedAt: farmer.updated_at,
    verificationStatus: farmer.verification_status,
    rejectionReason: farmer.rejection_reason,
  };
}

export default router;
