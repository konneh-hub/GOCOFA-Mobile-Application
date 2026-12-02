import { Router } from 'express';

import { cacheResponse } from './cache.js';
import { config } from './config.js';
import { writeAuditLog } from './audit-log-service.js';
import { requireAdmin, requireAuth, requirePermission } from './middleware/auth.js';
import {
  isValidUuid,
  parseCocoaPurchaseInput,
  parseVerificationInput,
  ValidationError,
} from './validation.js';

const router = Router();
const moduleResource = 'module_cocoa_purchasing';

router.use(requireAuth);

router.get('/', requirePermission(moduleResource, 'read'), cacheResponse(), async (request, response) => {
  const result = await queryPurchaseRows(request.app.locals.pool, request.auth.userId);
  return response.json({ purchases: result.rows.map(toPurchaseResponse) });
});

router.post('/', requirePermission(moduleResource, 'create'), async (request, response) => {
  let input;
  try {
    input = parseCocoaPurchaseInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const farmer = await client.query(
      'SELECT id FROM farmers WHERE id = $1 FOR KEY SHARE',
      [input.farmerId],
    );
    if (farmer.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }
    if (input.farmId) {
      const farm = await client.query(
        'SELECT id FROM farms WHERE id = $1 AND farmer_id = $2 FOR KEY SHARE',
        [input.farmId, input.farmerId],
      );
      if (farm.rowCount === 0) {
        await client.query('ROLLBACK');
        return response.status(400).json({ error: 'Selected farm does not belong to this farmer.' });
      }
    }

    const inserted = await client.query(
      `INSERT INTO cocoa_purchases (
         farmer_id, farm_id, cost_per_kg, quantity_kg, latitude, longitude,
         location_captured_at, payment_method, payment_provider,
         payment_proof_secure_url, payment_proof_public_id, purchased_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        input.farmerId,
        input.farmId,
        input.costPerKg,
        input.quantityKg,
        input.latitude,
        input.longitude,
        input.locationCapturedAt,
        input.paymentMethod,
        input.paymentProvider,
        input.paymentProof?.secureUrl ?? null,
        input.paymentProof?.publicId ?? null,
        request.auth.userId,
      ],
    );
    await insertPurchasePhotos(client, inserted.rows[0].id, input.photos);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'cocoa_purchase.created',
      resource: 'cocoa_purchase',
      resourceId: inserted.rows[0].id,
      summary: 'A cocoa purchase was recorded.',
      afterData: {
        farmerId: input.farmerId,
        farmId: input.farmId,
        quantityKg: input.quantityKg,
        costPerKg: input.costPerKg,
        paymentMethod: input.paymentMethod,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    const purchases = await queryPurchaseRows(
      client,
      request.auth.userId,
      inserted.rows[0].id,
    );
    await client.query('COMMIT');
    return response.status(201).json({ purchase: toPurchaseResponse(purchases.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.put('/:purchaseId/review', requireAdmin, async (request, response) => {
  if (!isValidUuid(request.params.purchaseId)) {
    return response.status(400).json({ error: 'purchaseId must be a valid UUID.' });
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
      'SELECT id, verification_status FROM cocoa_purchases WHERE id = $1 FOR UPDATE',
      [request.params.purchaseId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Cocoa purchase not found.' });
    }
    if (existing.rows[0].verification_status !== 'pending') {
      await client.query('ROLLBACK');
      return response.status(409).json({ error: 'Only pending purchases can be reviewed.' });
    }

    await client.query(
      `UPDATE cocoa_purchases
       SET verification_status = $2,
           rejection_reason = $3,
           reviewed_by = $4,
           reviewed_at = NOW()
       WHERE id = $1`,
      [
        request.params.purchaseId,
        input.status,
        input.rejectionReason,
        request.auth.userId,
      ],
    );
    if (input.status === 'verified') {
      await client.query(
        `INSERT INTO inventory_receipts (purchase_id, received_by)
         VALUES ($1, $2)`,
        [request.params.purchaseId, request.auth.userId],
      );
    }
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: `cocoa_purchase.${input.status}`,
      resource: 'cocoa_purchase',
      resourceId: request.params.purchaseId,
      summary: input.status === 'verified'
        ? 'A cocoa purchase was verified and added to inventory.'
        : 'A cocoa purchase was rejected.',
      beforeData: { verificationStatus: existing.rows[0].verification_status },
      afterData: { verificationStatus: input.status, rejectionReason: input.rejectionReason },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });

    const purchases = await queryPurchaseRows(
      client,
      request.auth.userId,
      request.params.purchaseId,
    );
    await client.query('COMMIT');
    return response.json({ purchase: toPurchaseResponse(purchases.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.put('/:purchaseId', requirePermission(moduleResource, 'update'), async (request, response) => {
  if (!isValidUuid(request.params.purchaseId)) {
    return response.status(400).json({ error: 'purchaseId must be a valid UUID.' });
  }

  let input;
  try {
    input = parseCocoaPurchaseInput(request.body, config.cloudinary.cloudName);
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
      'SELECT id, verification_status FROM cocoa_purchases WHERE id = $1 FOR UPDATE',
      [request.params.purchaseId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Cocoa purchase not found.' });
    }
    if (existing.rows[0].verification_status === 'verified') {
      await client.query('ROLLBACK');
      return response.status(409).json({ error: 'Verified purchases cannot be changed.' });
    }

    const farmer = await client.query(
      'SELECT id FROM farmers WHERE id = $1 FOR KEY SHARE',
      [input.farmerId],
    );
    if (farmer.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Farmer not found.' });
    }
    if (input.farmId) {
      const farm = await client.query(
        'SELECT id FROM farms WHERE id = $1 AND farmer_id = $2 FOR KEY SHARE',
        [input.farmId, input.farmerId],
      );
      if (farm.rowCount === 0) {
        await client.query('ROLLBACK');
        return response.status(400).json({ error: 'Selected farm does not belong to this farmer.' });
      }
    }

    await client.query(
      `UPDATE cocoa_purchases
       SET farmer_id = $2,
           farm_id = $3,
           cost_per_kg = $4,
           quantity_kg = $5,
           latitude = COALESCE($6, latitude),
           longitude = COALESCE($7, longitude),
           location_captured_at = COALESCE($8, location_captured_at),
           payment_method = $9,
           payment_provider = $10,
           payment_proof_secure_url = $11,
           payment_proof_public_id = $12,
           verification_status = 'pending',
           rejection_reason = NULL,
           reviewed_by = NULL,
           reviewed_at = NULL
       WHERE id = $1`,
      [
        request.params.purchaseId,
        input.farmerId,
        input.farmId,
        input.costPerKg,
        input.quantityKg,
        input.latitude,
        input.longitude,
        input.locationCapturedAt,
        input.paymentMethod,
        input.paymentProvider,
        input.paymentProof?.secureUrl ?? null,
        input.paymentProof?.publicId ?? null,
      ],
    );
    await client.query('DELETE FROM cocoa_purchase_photos WHERE purchase_id = $1', [
      request.params.purchaseId,
    ]);
    await insertPurchasePhotos(client, request.params.purchaseId, input.photos);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'cocoa_purchase.updated',
      resource: 'cocoa_purchase',
      resourceId: request.params.purchaseId,
      summary: 'A pending cocoa purchase was updated.',
      beforeData: { verificationStatus: existing.rows[0].verification_status },
      afterData: {
        farmerId: input.farmerId,
        farmId: input.farmId,
        quantityKg: input.quantityKg,
        costPerKg: input.costPerKg,
        verificationStatus: 'pending',
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    const purchases = await queryPurchaseRows(
      client,
      request.auth.userId,
      request.params.purchaseId,
    );
    await client.query('COMMIT');
    return response.json({ purchase: toPurchaseResponse(purchases.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.delete('/:purchaseId', requirePermission(moduleResource, 'delete'), async (request, response) => {
  if (!isValidUuid(request.params.purchaseId)) {
    return response.status(400).json({ error: 'purchaseId must be a valid UUID.' });
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id, verification_status FROM cocoa_purchases WHERE id = $1 FOR UPDATE',
      [request.params.purchaseId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Cocoa purchase not found.' });
    }
    if (existing.rows[0].verification_status === 'verified') {
      await client.query('ROLLBACK');
      return response.status(409).json({ error: 'Verified purchases cannot be deleted.' });
    }
    await client.query('DELETE FROM cocoa_purchases WHERE id = $1', [request.params.purchaseId]);
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'cocoa_purchase.deleted',
      resource: 'cocoa_purchase',
      resourceId: request.params.purchaseId,
      summary: 'A pending cocoa purchase was deleted.',
      beforeData: { verificationStatus: existing.rows[0].verification_status },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    await client.query('COMMIT');
    return response.json({ deletedPurchaseId: request.params.purchaseId });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

async function insertPurchasePhotos(client, purchaseId, photos) {
  for (const [position, photo] of photos.entries()) {
    await client.query(
      `INSERT INTO cocoa_purchase_photos (purchase_id, secure_url, public_id, position)
       VALUES ($1, $2, $3, $4)`,
      [purchaseId, photo.secureUrl, photo.publicId, position],
    );
  }
}

function queryPurchaseRows(pool, userId, purchaseId = null) {
  return pool.query(
    `SELECT purchases.id, purchases.transaction_id, purchases.farmer_id,
            farmers.full_name AS farmer_name, purchases.farm_id, farms.farm_code,
            purchases.cost_per_kg, purchases.quantity_kg, purchases.total_cost,
            purchases.latitude, purchases.longitude, purchases.location_captured_at,
            purchases.payment_method, purchases.payment_provider,
            purchases.payment_proof_secure_url, purchases.payment_proof_public_id,
            receipts.receipt_number,
            purchases.purchased_by, purchases.reviewed_by, purchases.reviewed_at,
            purchases.verification_status,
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
                      AND viewer_permission.resource = 'module_cocoa_purchasing'
                      AND viewer_permission.action = 'create'
                  )
                )
            ) THEN purchases.rejection_reason ELSE NULL END AS rejection_reason,
            purchases.created_at, purchases.updated_at,
            COALESCE(
              jsonb_agg(
                jsonb_build_object(
                  'id', photos.id,
                  'secureUrl', photos.secure_url,
                  'publicId', photos.public_id,
                  'createdAt', photos.created_at,
                  'updatedAt', photos.updated_at
                )
                ORDER BY photos.position
              ) FILTER (WHERE photos.id IS NOT NULL),
              '[]'::jsonb
            ) AS photos
     FROM cocoa_purchases AS purchases
     JOIN farmers ON farmers.id = purchases.farmer_id
     LEFT JOIN farms ON farms.id = purchases.farm_id
     LEFT JOIN inventory_receipts AS receipts ON receipts.purchase_id = purchases.id
     LEFT JOIN cocoa_purchase_photos AS photos ON photos.purchase_id = purchases.id
     WHERE $2::uuid IS NULL OR purchases.id = $2
     GROUP BY purchases.id, farmers.full_name, farms.farm_code, receipts.receipt_number
     ORDER BY purchases.created_at DESC
     LIMIT 500`,
    [userId, purchaseId],
  );
}

function toPurchaseResponse(purchase) {
  return {
    id: purchase.id,
    transactionId: purchase.transaction_id,
    farmerId: purchase.farmer_id,
    farmerName: purchase.farmer_name,
    farmId: purchase.farm_id,
    farmCode: purchase.farm_code,
    costPerKg: Number(purchase.cost_per_kg),
    quantityKg: Number(purchase.quantity_kg),
    totalCost: Number(purchase.total_cost),
    latitude: purchase.latitude === null ? null : Number(purchase.latitude),
    longitude: purchase.longitude === null ? null : Number(purchase.longitude),
    locationCapturedAt: purchase.location_captured_at,
    paymentMethod: purchase.payment_method,
    paymentProvider: purchase.payment_provider,
    paymentProof: purchase.payment_proof_secure_url
      ? {
          secureUrl: purchase.payment_proof_secure_url,
          publicId: purchase.payment_proof_public_id,
        }
      : null,
    receiptNumber: purchase.receipt_number,
    purchasedBy: purchase.purchased_by,
    reviewedBy: purchase.reviewed_by,
    reviewedAt: purchase.reviewed_at,
    verificationStatus: purchase.verification_status,
    rejectionReason: purchase.rejection_reason,
    photos: purchase.photos,
    createdAt: purchase.created_at,
    updatedAt: purchase.updated_at,
  };
}

export default router;
