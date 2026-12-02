import { Router } from 'express';

import { config } from './config.js';
import { writeAuditLog } from './audit-log-service.js';
import { cacheResponse } from './cache.js';
import { requireAdmin, requireAuth, requirePermission } from './middleware/auth.js';
import {
  isValidUuid,
  parseProductInput,
  parseVerificationInput,
  ValidationError,
} from './validation.js';

const router = Router();
const productResource = 'module_product_management';
const inventoryResource = 'module_inventory_management';

router.use(requireAuth);

router.get(
  '/inventory-sources',
  requirePermission(productResource, 'create'),
  requirePermission(inventoryResource, 'read'),
  cacheResponse(),
  async (request, response) => {
    const result = await request.app.locals.pool.query(
      `SELECT receipts.id AS receipt_id, receipts.receipt_number,
              purchases.transaction_id, farmers.full_name AS farmer_name,
              farms.farm_code, farmers.district,
              chiefdoms.name AS chiefdom_name, farmers.community,
              purchases.quantity_kg,
              COALESCE(allocated.quantity_kg, 0) AS allocated_quantity_kg,
              photo.secure_url AS photo_secure_url,
              photo.public_id AS photo_public_id
       FROM inventory_receipts AS receipts
       JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id
       JOIN farmers ON farmers.id = purchases.farmer_id
       JOIN chiefdoms
         ON chiefdoms.id = farmers.chiefdom_id
        AND chiefdoms.province_id = farmers.province_id
       LEFT JOIN farms ON farms.id = purchases.farm_id
       JOIN LATERAL (
         SELECT secure_url, public_id
         FROM cocoa_purchase_photos
         WHERE purchase_id = purchases.id
         ORDER BY position
         LIMIT 1
       ) AS photo ON TRUE
       LEFT JOIN LATERAL (
         SELECT SUM(quantity_kg) AS quantity_kg
         FROM products AS reservations
         WHERE reservations.source_receipt_id = receipts.id
           AND reservations.verification_status IN ('pending', 'verified')
       ) AS allocated ON TRUE
       WHERE purchases.quantity_kg > COALESCE(allocated.quantity_kg, 0)
       ORDER BY receipts.received_at DESC
       LIMIT 500`,
    );

    return response.json({
      sources: result.rows.map((source) => ({
        receiptId: source.receipt_id,
        receiptNumber: source.receipt_number,
        transactionId: source.transaction_id,
        farmerName: source.farmer_name,
        farmCode: source.farm_code,
        district: source.district,
        chiefdom: source.chiefdom_name,
        community: source.community,
        availableQuantityKg: Number(source.quantity_kg) - Number(source.allocated_quantity_kg),
        photo: {
          secureUrl: source.photo_secure_url,
          publicId: source.photo_public_id,
        },
      })),
    });
  },
);

router.get(
  '/',
  requirePermission(productResource, 'read'),
  cacheResponse(),
  async (request, response) => {
    const products = await queryProducts(request.app.locals.pool);
    return response.json({ products: products.map(toProductResponse) });
  },
);

router.post('/', requirePermission(productResource, 'create'), async (request, response) => {
  let input;
  try {
    input = parseProductInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    let photo = input.photo;
    let origin = { district: null, chiefdom: null, community: null };
    if (input.sourceReceiptId) {
      const sourceResult = await client.query(
        `SELECT receipts.id, purchases.quantity_kg, farmers.district,
                chiefdoms.name AS chiefdom_name, farmers.community,
                photo.secure_url AS photo_secure_url,
                photo.public_id AS photo_public_id
         FROM inventory_receipts AS receipts
         JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id
         JOIN farmers ON farmers.id = purchases.farmer_id
         JOIN chiefdoms
           ON chiefdoms.id = farmers.chiefdom_id
          AND chiefdoms.province_id = farmers.province_id
         JOIN LATERAL (
           SELECT secure_url, public_id
           FROM cocoa_purchase_photos
           WHERE purchase_id = purchases.id
           ORDER BY position
           LIMIT 1
         ) AS photo ON TRUE
         WHERE receipts.id = $1
         FOR UPDATE OF receipts`,
        [input.sourceReceiptId],
      );
      if (sourceResult.rowCount === 0) {
        await client.query('ROLLBACK');
        return response.status(404).json({
          error: 'The selected inventory receipt is unavailable or has no purchase photo.',
        });
      }

      const source = sourceResult.rows[0];
      const allocatedResult = await client.query(
        `SELECT COALESCE(SUM(quantity_kg), 0) AS quantity_kg
         FROM products
         WHERE source_receipt_id = $1
           AND verification_status IN ('pending', 'verified')`,
        [input.sourceReceiptId],
      );
      const remainingKg = Number(source.quantity_kg) - Number(allocatedResult.rows[0].quantity_kg);
      if (Number(input.quantityKg) > remainingKg + 0.0000001) {
        await client.query('ROLLBACK');
        return response.status(409).json({
          error: `Only ${Math.max(0, remainingKg).toFixed(3)} kg remain in the selected inventory receipt.`,
        });
      }

      photo = {
        secureUrl: source.photo_secure_url,
        publicId: source.photo_public_id,
      };
      origin = {
        district: source.district,
        chiefdom: source.chiefdom_name,
        community: source.community,
      };
    }

    const inserted = await client.query(
      `INSERT INTO products (
         name, photo_secure_url, photo_public_id, source_receipt_id,
         origin_district, origin_chiefdom, origin_community,
         quantity_kg, price_per_kg, available, submitted_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        input.name,
        photo.secureUrl,
        photo.publicId,
        input.sourceReceiptId,
        origin.district,
        origin.chiefdom,
        origin.community,
        input.quantityKg,
        input.pricePerKg,
        input.available,
        request.auth.userId,
      ],
    );
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: 'product.created',
      resource: 'product',
      resourceId: inserted.rows[0].id,
      summary: 'A product listing was created.',
      afterData: {
        name: input.name,
        sourceReceiptId: input.sourceReceiptId,
        quantityKg: input.quantityKg,
        pricePerKg: input.pricePerKg,
        available: input.available,
      },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });
    const products = await queryProducts(client, inserted.rows[0].id);
    await client.query('COMMIT');
    return response.status(201).json({ product: toProductResponse(products[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

router.put(
  '/:productId/availability',
  requirePermission(productResource, 'update'),
  async (request, response) => {
    const { productId } = request.params;
    if (!isValidUuid(productId)) {
      return response.status(400).json({ error: 'productId must be a valid UUID.' });
    }
    if (typeof request.body?.available !== 'boolean') {
      return response.status(400).json({ error: 'available must be true or false.' });
    }

    const client = await request.app.locals.pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        `SELECT id, available, verification_status, quantity_kg, fulfilled_quantity_kg
         FROM products
         WHERE id = $1
         FOR UPDATE`,
        [productId],
      );
      if (existing.rowCount === 0 || existing.rows[0].verification_status !== 'verified') {
        await client.query('ROLLBACK');
        return response.status(404).json({ error: 'Approved product not found.' });
      }
      if (
        request.body.available &&
        Number(existing.rows[0].fulfilled_quantity_kg) >= Number(existing.rows[0].quantity_kg)
      ) {
        await client.query('ROLLBACK');
        return response.status(409).json({
          error: 'This product has no remaining stock and cannot be made available.',
        });
      }

      await client.query(
        'UPDATE products SET available = $2 WHERE id = $1',
        [productId, request.body.available],
      );
      await writeAuditLog(client, {
        actorId: request.auth.userId,
        action: 'product.availability_changed',
        resource: 'product',
        resourceId: productId,
        summary: request.body.available
          ? 'A product listing was made available.'
          : 'A product listing was made unavailable.',
        beforeData: { available: existing.rows[0].available },
        afterData: { available: request.body.available },
        ipAddress: request.ip,
        userAgent: request.get('user-agent'),
        requestId: request.id ?? null,
      });

      const products = await queryProducts(client, productId);
      await client.query('COMMIT');
      return response.json({ product: toProductResponse(products[0]) });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },
);

router.put('/:productId/review', requireAdmin, async (request, response) => {
  const { productId } = request.params;
  if (!isValidUuid(productId)) {
    return response.status(400).json({ error: 'productId must be a valid UUID.' });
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
      'SELECT id, verification_status FROM products WHERE id = $1 FOR UPDATE',
      [productId],
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Product not found.' });
    }
    if (existing.rows[0].verification_status !== 'pending') {
      await client.query('ROLLBACK');
      return response.status(409).json({ error: 'This product has already been reviewed.' });
    }

    await client.query(
      `UPDATE products
       SET verification_status = $2,
           rejection_reason = $3,
           reviewed_by = $4,
           reviewed_at = NOW()
       WHERE id = $1`,
      [productId, input.status, input.rejectionReason, request.auth.userId],
    );
    await writeAuditLog(client, {
      actorId: request.auth.userId,
      action: `product.${input.status}`,
      resource: 'product',
      resourceId: productId,
      summary: input.status === 'verified' ? 'A product listing was verified.' : 'A product listing was rejected.',
      beforeData: { verificationStatus: existing.rows[0].verification_status },
      afterData: { verificationStatus: input.status, rejectionReason: input.rejectionReason },
      ipAddress: request.ip,
      userAgent: request.get('user-agent'),
      requestId: request.id ?? null,
    });

    const products = await queryProducts(client, productId);
    await client.query('COMMIT');
    return response.json({ product: toProductResponse(products[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

export async function queryProducts(pool, productId = null, publicOnly = false) {
  const result = await pool.query(
    `SELECT products.id, products.product_code, products.name,
            products.photo_secure_url, products.photo_public_id,
            products.source_receipt_id, receipts.receipt_number AS source_receipt_number,
            purchases.transaction_id AS source_transaction_id,
            products.origin_district, products.origin_chiefdom, products.origin_community,
            products.quantity_kg - products.fulfilled_quantity_kg AS quantity_kg,
            products.price_per_kg, products.available,
            products.verification_status, products.rejection_reason,
            products.reviewed_at, products.created_at, products.updated_at,
            CASE WHEN products.source_receipt_id IS NULL THEN NULL
                 ELSE GREATEST(
                   purchases.quantity_kg - COALESCE(allocated.quantity_kg, 0),
                   0
                 )
            END AS source_available_quantity_kg
     FROM products
     LEFT JOIN inventory_receipts AS receipts ON receipts.id = products.source_receipt_id
     LEFT JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id
     LEFT JOIN LATERAL (
       SELECT SUM(quantity_kg) AS quantity_kg
       FROM products AS reservations
       WHERE reservations.source_receipt_id = products.source_receipt_id
         AND reservations.verification_status IN ('pending', 'verified')
     ) AS allocated ON TRUE
     WHERE ($1::uuid IS NULL OR products.id = $1)
       AND (NOT $2::boolean OR (
         products.verification_status = 'verified'
         AND products.available = TRUE
         AND products.quantity_kg > products.fulfilled_quantity_kg
       ))
     ORDER BY products.created_at DESC
     LIMIT 500`,
    [productId, publicOnly],
  );
  return result.rows;
}

export function toProductResponse(product) {
  return {
    id: product.id,
    productCode: product.product_code,
    name: product.name,
    photo: {
      secureUrl: product.photo_secure_url,
      publicId: product.photo_public_id,
    },
    sourceReceiptId: product.source_receipt_id,
    sourceReceiptNumber: product.source_receipt_number,
    sourceTransactionId: product.source_transaction_id,
    originDistrict: product.origin_district,
    originChiefdom: product.origin_chiefdom,
    originCommunity: product.origin_community,
    quantityKg: Number(product.quantity_kg),
    pricePerKg: Number(product.price_per_kg),
    available: product.available,
    sourceAvailableQuantityKg: product.source_available_quantity_kg === null
      ? null
      : Number(product.source_available_quantity_kg),
    verificationStatus: product.verification_status,
    rejectionReason: product.rejection_reason,
    reviewedAt: product.reviewed_at,
    createdAt: product.created_at,
    updatedAt: product.updated_at,
  };
}

export function toMarketplaceProductResponse(product) {
  return {
    productCode: product.product_code,
    name: product.name,
    photo: {
      secureUrl: product.photo_secure_url,
      publicId: product.photo_public_id,
    },
    originDistrict: product.origin_district,
    originChiefdom: product.origin_chiefdom,
    originCommunity: product.origin_community,
    quantityKg: Number(product.quantity_kg),
    pricePerKg: Number(product.price_per_kg),
    available: product.available,
    createdAt: product.created_at,
  };
}

export { productResource, inventoryResource };

export default router;
