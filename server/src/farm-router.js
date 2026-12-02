import { Router } from 'express';

import { config } from './config.js';
import { writeAuditLog } from './audit-log-service.js';
import { cacheResponse } from './cache.js';
import { requireAdmin, requireAuth, requirePermission } from './middleware/auth.js';
import {
  isValidUuid,
  parseFarmInput,
  parseVerificationInput,
  ValidationError,
} from './validation.js';

const router = Router();
const moduleResource = 'module_farm_gps_mapping';

router.use(requireAuth);

router.get('/', requirePermission(moduleResource, 'read'), cacheResponse(), async (request, response) => {
  const result = await queryFarmRows(
    request.app.locals.pool,
    request.auth.userId,
    null,
  );
  return response.json({ farms: result.rows.map(toFarmResponse) });
});

router.post('/', requirePermission(moduleResource, 'create'), async (request, response) => {
  let input;
  try {
    input = parseFarmInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const pool = request.app.locals.pool;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO farms (
         farmer_id, latitude, longitude, boundary, area_hectares, registered_by
       )
       SELECT farmers.id, $2, $3, $4::jsonb, $5, $6
       FROM farmers
       WHERE farmers.id = $1
       RETURNING id`,
      [
        input.farmerId,
        input.latitude,
        input.longitude,
        JSON.stringify(input.boundary),
        input.areaHectares,
        request.auth.userId,
      ],
    );
    if (inserted.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }

    await insertFarmPhotos(client, inserted.rows[0].id, input.photos);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'farm.created',
      resource: 'farm',
      resourceId: inserted.rows[0].id,
      summary: 'A farm registration was created.',
      afterData: {
        farmerId: input.farmerId,
        latitude: input.latitude,
        longitude: input.longitude,
        areaHectares: input.areaHectares,
        photoCount: input.photos.length,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    const farms = await queryFarmRows(client, request.auth.userId, inserted.rows[0].id);
    await client.query('COMMIT');
    return response.status(201).json({ farm: toFarmResponse(farms.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.put('/:farmId/review', requireAdmin, async (request, response) => {
  if (!isValidUuid(request.params.farmId)) {
    return response.status(400).json({ error: 'farmId must be a valid UUID.' });
  }

  let input;
  try {
    input = parseVerificationInput(request.body);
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
      'SELECT id, verification_status FROM farms WHERE id = $1 FOR UPDATE',
      [request.params.farmId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farm not found.' });
    }

    await client.query(
      `UPDATE farms
       SET verification_status = $2,
           rejection_reason = $3,
           reviewed_by = $4,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [request.params.farmId, input.status, input.rejectionReason, request.auth.userId],
    );
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: `farm.${input.status}`,
      resource: 'farm',
      resourceId: request.params.farmId,
      summary: input.status === 'verified' ? 'A farm was verified.' : 'A farm was rejected.',
      beforeData: { verificationStatus: existing.rows[0].verification_status },
      afterData: { verificationStatus: input.status, rejectionReason: input.rejectionReason },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });

    const farms = await queryFarmRows(client, request.auth.userId, request.params.farmId);
    await client.query('COMMIT');
    return response.json({ farm: toFarmResponse(farms.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.put('/:farmId', requirePermission(moduleResource, 'update'), async (request, response) => {
  if (!isValidUuid(request.params.farmId)) {
    return response.status(400).json({ error: 'farmId must be a valid UUID.' });
  }

  let input;
  try {
    input = parseFarmInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const pool = request.app.locals.pool;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingFarm = await client.query(
      'SELECT id, farmer_id, verification_status, area_hectares FROM farms WHERE id = $1 FOR UPDATE',
      [request.params.farmId],
    );
    if (existingFarm.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farm not found.' });
    }
    const existingFarmer = await client.query(
      'SELECT id FROM farmers WHERE id = $1',
      [input.farmerId],
    );
    if (existingFarmer.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }

    const updated = await client.query(
      `UPDATE farms
       SET farmer_id = $2,
           latitude = $3,
           longitude = $4,
           boundary = $5::jsonb,
           area_hectares = $6,
           verification_status = 'pending',
           rejection_reason = NULL,
           reviewed_by = NULL,
           reviewed_at = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id`,
      [
        request.params.farmId,
        input.farmerId,
        input.latitude,
        input.longitude,
        JSON.stringify(input.boundary),
        input.areaHectares,
      ],
    );
    if (updated.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farm not found.' });
    }

    await client.query('DELETE FROM farm_photos WHERE farm_id = $1', [request.params.farmId]);
    await insertFarmPhotos(client, request.params.farmId, input.photos);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'farm.updated',
      resource: 'farm',
      resourceId: request.params.farmId,
      summary: 'A farm registration was updated and returned to pending review.',
      beforeData: {
        farmerId: existingFarm.rows[0].farmer_id,
        verificationStatus: existingFarm.rows[0].verification_status,
        areaHectares: existingFarm.rows[0].area_hectares,
      },
      afterData: {
        farmerId: input.farmerId,
        verificationStatus: 'pending',
        areaHectares: input.areaHectares,
        photoCount: input.photos.length,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    const farms = await queryFarmRows(client, request.auth.userId, request.params.farmId);
    await client.query('COMMIT');
    return response.json({ farm: toFarmResponse(farms.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.delete('/:farmId', requirePermission(moduleResource, 'delete'), async (request, response) => {
  if (!isValidUuid(request.params.farmId)) {
    return response.status(400).json({ error: 'farmId must be a valid UUID.' });
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id, verification_status, farmer_id FROM farms WHERE id = $1 FOR UPDATE',
      [request.params.farmId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farm not found.' });
    }

    await client.query('DELETE FROM farms WHERE id = $1', [request.params.farmId]);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'farm.deleted',
      resource: 'farm',
      resourceId: request.params.farmId,
      summary: 'A farm record was deleted.',
      beforeData: {
        farmerId: existing.rows[0].farmer_id,
        verificationStatus: existing.rows[0].verification_status,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    await client.query('COMMIT');
    return response.json({ deletedFarmId: request.params.farmId });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

async function insertFarmPhotos(client, farmId, photos) {
  for (const [position, photo] of photos.entries()) {
    await client.query(
      `INSERT INTO farm_photos (farm_id, secure_url, public_id, position)
       VALUES ($1, $2, $3, $4)`,
      [farmId, photo.secureUrl, photo.publicId, position],
    );
  }
}

function queryFarmRows(pool, userId, farmId) {
  return pool.query(
    `SELECT farms.id, farms.farm_code, farms.farmer_id,
            farms.latitude, farms.longitude,
            farmers.full_name AS farmer_name, farms.boundary, farms.area_hectares,
            farms.verification_status,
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
                      AND viewer_permission.resource = 'module_farm_gps_mapping'
                      AND viewer_permission.action = 'create'
                  )
                )
            ) THEN farms.rejection_reason ELSE NULL END AS rejection_reason,
            farms.created_at, farms.updated_at,
            COALESCE(
              jsonb_agg(
                jsonb_build_object(
                  'id', farm_photos.id,
                  'secureUrl', farm_photos.secure_url,
                  'publicId', farm_photos.public_id,
                  'createdAt', farm_photos.created_at,
                  'updatedAt', farm_photos.updated_at
                )
                ORDER BY farm_photos.position
              ) FILTER (WHERE farm_photos.id IS NOT NULL),
              '[]'::jsonb
            ) AS photos
     FROM farms
     JOIN farmers ON farmers.id = farms.farmer_id
     LEFT JOIN farm_photos ON farm_photos.farm_id = farms.id
     WHERE $2::uuid IS NULL OR farms.id = $2
     GROUP BY farms.id, farmers.full_name
     ORDER BY farms.created_at DESC
     LIMIT 500`,
    [userId, farmId],
  );
}

function toFarmResponse(farm) {
  return {
    id: farm.id,
    farmCode: farm.farm_code,
    farmerId: farm.farmer_id,
    farmerName: farm.farmer_name,
    latitude: Number(farm.latitude),
    longitude: Number(farm.longitude),
    boundary: farm.boundary,
    areaHectares: Number(farm.area_hectares),
    verificationStatus: farm.verification_status,
    rejectionReason: farm.rejection_reason,
    photos: farm.photos,
    createdAt: farm.created_at,
    updatedAt: farm.updated_at,
  };
}

export default router;
