import { Router } from 'express';

import { cacheResponse } from './cache.js';
import { requireAuth, requirePermission } from './middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requirePermission('module_inventory_management', 'read'),
  cacheResponse(),
  async (request, response) => {
    const result = await request.app.locals.pool.query(
      `SELECT receipts.id, receipts.purchase_id, receipts.received_by,
              receipts.received_at, receipts.created_at, receipts.updated_at,
              receipts.receipt_number,
              purchases.transaction_id, purchases.farmer_id,
              farmers.full_name AS farmer_name, purchases.farm_id, farms.farm_code,
              purchases.cost_per_kg, purchases.quantity_kg, purchases.total_cost,
              purchases.latitude, purchases.longitude, purchases.location_captured_at,
              purchases.payment_method, purchases.payment_provider,
              purchases.payment_proof_secure_url, purchases.payment_proof_public_id,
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
       FROM inventory_receipts AS receipts
       JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id
       JOIN farmers ON farmers.id = purchases.farmer_id
       LEFT JOIN farms ON farms.id = purchases.farm_id
       LEFT JOIN cocoa_purchase_photos AS photos ON photos.purchase_id = purchases.id
       GROUP BY receipts.id, purchases.id, farmers.full_name, farms.farm_code
       ORDER BY receipts.received_at DESC
       LIMIT 500`,
    );
    const receipts = result.rows.map((receipt) => ({
      id: receipt.id,
      purchaseId: receipt.purchase_id,
      receivedBy: receipt.received_by,
      receivedAt: receipt.received_at,
      receiptNumber: receipt.receipt_number,
      transactionId: receipt.transaction_id,
      farmerId: receipt.farmer_id,
      farmerName: receipt.farmer_name,
      farmId: receipt.farm_id,
      farmCode: receipt.farm_code,
      costPerKg: Number(receipt.cost_per_kg),
      quantityKg: Number(receipt.quantity_kg),
      totalCost: Number(receipt.total_cost),
      latitude: receipt.latitude === null ? null : Number(receipt.latitude),
      longitude: receipt.longitude === null ? null : Number(receipt.longitude),
      locationCapturedAt: receipt.location_captured_at,
      paymentMethod: receipt.payment_method,
      paymentProvider: receipt.payment_provider,
      paymentProof: receipt.payment_proof_secure_url
        ? {
            secureUrl: receipt.payment_proof_secure_url,
            publicId: receipt.payment_proof_public_id,
          }
        : null,
      photos: receipt.photos,
      createdAt: receipt.created_at,
      updatedAt: receipt.updated_at,
    }));
    return response.json({
      receipts,
      totalQuantityKg: receipts.reduce((total, receipt) => total + receipt.quantityKg, 0),
    });
  },
);

export default router;
