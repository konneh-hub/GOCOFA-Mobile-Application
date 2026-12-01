import { Router } from 'express';

import { cacheResponse } from './cache.js';
import { requireAuth, requirePermission } from './middleware/auth.js';

const router = Router();

const definitions = [
  {
    path: '/farmers',
    moduleId: 'farmer-management',
    resource: 'module_farmer_management',
    load: loadFarmerAnalytics,
  },
  {
    path: '/farms',
    moduleId: 'farm-gps-mapping',
    resource: 'module_farm_gps_mapping',
    load: loadFarmAnalytics,
  },
  {
    path: '/cocoa-purchasing',
    moduleId: 'cocoa-purchasing',
    resource: 'module_cocoa_purchasing',
    load: loadPurchaseAnalytics,
  },
  {
    path: '/inventory',
    moduleId: 'inventory-management',
    resource: 'module_inventory_management',
    load: loadInventoryAnalytics,
  },
  {
    path: '/products',
    moduleId: 'product-management',
    resource: 'module_product_management',
    load: loadProductAnalytics,
  },
];

for (const definition of definitions) {
  for (const path of new Set([definition.path, `/${definition.moduleId}`])) {
    router.get(
      path,
      requireAuth,
      requirePermission(definition.resource, 'read'),
      cacheResponse(),
      async (request, response) => {
        return response.json(await definition.load(request.app.locals.pool, definition.moduleId));
      },
    );
  }
}

async function loadFarmerAnalytics(pool, moduleId) {
  const [status, monthly] = await Promise.all([
    pool.query(
      `SELECT verification_status, COUNT(*)::int AS count
       FROM farmers
       GROUP BY verification_status`,
    ),
    loadMonthlyCounts(pool, 'farmers'),
  ]);
  const counts = statusCounts(status.rows);
  return {
    moduleId,
    stats: [
      stat('Farmers', sumCounts(counts)),
      stat('Verified', counts.verified),
      stat('Pending review', counts.pending),
      stat('Rejected', counts.rejected),
    ],
    charts: [
      chart('Farmers by verification status', statusSeries(counts)),
      chart('New farmer registrations · last 6 months', monthly),
    ],
  };
}

async function loadFarmAnalytics(pool, moduleId) {
  const [status, monthly, area] = await Promise.all([
    pool.query(
      `SELECT verification_status, COUNT(*)::int AS count
       FROM farms
       GROUP BY verification_status`,
    ),
    loadMonthlyCounts(pool, 'farms'),
    pool.query('SELECT COALESCE(SUM(area_hectares), 0) AS area FROM farms'),
  ]);
  const counts = statusCounts(status.rows);
  return {
    moduleId,
    stats: [
      stat('Registered farms', sumCounts(counts)),
      stat('Verified', counts.verified),
      stat('Pending review', counts.pending),
      stat('Mapped area', Number(area.rows[0].area), 'ha'),
    ],
    charts: [
      chart('Farms by verification status', statusSeries(counts)),
      chart('New farm registrations · last 6 months', monthly),
    ],
  };
}

async function loadPurchaseAnalytics(pool, moduleId) {
  const [status, monthly] = await Promise.all([
    pool.query(
      `SELECT verification_status, COUNT(*)::int AS count,
              COALESCE(SUM(quantity_kg), 0) AS quantity_kg
       FROM cocoa_purchases
       GROUP BY verification_status`,
    ),
    pool.query(
      `SELECT to_char(months.month, 'YYYY-MM') AS label,
              COALESCE(purchases.quantity_kg, 0) AS value
       FROM (
         SELECT generate_series(
           date_trunc('month', CURRENT_DATE) - INTERVAL '5 months',
           date_trunc('month', CURRENT_DATE),
           INTERVAL '1 month'
         ) AS month
       ) AS months
       LEFT JOIN LATERAL (
         SELECT SUM(quantity_kg) AS quantity_kg
         FROM cocoa_purchases
         WHERE created_at >= months.month
           AND created_at < months.month + INTERVAL '1 month'
       ) AS purchases ON TRUE
       ORDER BY months.month`,
    ),
  ]);
  const counts = statusCounts(status.rows);
  const totalQuantity = status.rows.reduce(
    (total, row) => total + Number(row.quantity_kg),
    0,
  );
  return {
    moduleId,
    stats: [
      stat('Purchases', sumCounts(counts)),
      stat('Verified', counts.verified),
      stat('Pending review', counts.pending),
      stat('Cocoa purchased', totalQuantity, 'kg'),
    ],
    charts: [
      chart('Purchases by verification status', statusSeries(counts)),
      chart('Quantity purchased · last 6 months', series(monthly.rows)),
    ],
  };
}

async function loadInventoryAnalytics(pool, moduleId) {
  const [totals, monthly] = await Promise.all([
    pool.query(
      `SELECT COUNT(receipts.id)::int AS receipts,
              COALESCE(SUM(purchases.quantity_kg), 0) AS quantity_kg,
              COALESCE((
                SELECT SUM(products.quantity_kg)
                FROM products
                WHERE products.source_receipt_id IS NOT NULL
                  AND products.verification_status IN ('pending', 'verified')
              ), 0) AS allocated_quantity_kg
       FROM inventory_receipts AS receipts
       JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id`,
    ),
    pool.query(
      `SELECT to_char(months.month, 'YYYY-MM') AS label,
              COALESCE(receipts.quantity_kg, 0) AS value
       FROM (
         SELECT generate_series(
           date_trunc('month', CURRENT_DATE) - INTERVAL '5 months',
           date_trunc('month', CURRENT_DATE),
           INTERVAL '1 month'
         ) AS month
       ) AS months
       LEFT JOIN LATERAL (
         SELECT SUM(purchases.quantity_kg) AS quantity_kg
         FROM inventory_receipts AS inventory
         JOIN cocoa_purchases AS purchases ON purchases.id = inventory.purchase_id
         WHERE inventory.received_at >= months.month
           AND inventory.received_at < months.month + INTERVAL '1 month'
       ) AS receipts ON TRUE
       ORDER BY months.month`,
    ),
  ]);
  const totalQuantity = Number(totals.rows[0].quantity_kg);
  const allocatedQuantity = Number(totals.rows[0].allocated_quantity_kg);
  return {
    moduleId,
    stats: [
      stat('Verified receipts', Number(totals.rows[0].receipts)),
      stat('Purchased stock', totalQuantity, 'kg'),
      stat('Allocated to products', allocatedQuantity, 'kg'),
      stat('Unallocated stock', Math.max(totalQuantity - allocatedQuantity, 0), 'kg'),
    ],
    charts: [
      chart('Inventory stock allocation', [
        item('Unallocated', Math.max(totalQuantity - allocatedQuantity, 0)),
        item('Allocated', allocatedQuantity),
      ]),
      chart('Stock received · last 6 months', series(monthly.rows)),
    ],
  };
}

async function loadProductAnalytics(pool, moduleId) {
  const [status, monthly, stock] = await Promise.all([
    pool.query(
      `SELECT verification_status, COUNT(*)::int AS count
       FROM products
       GROUP BY verification_status`,
    ),
    loadMonthlyCounts(pool, 'products'),
    pool.query(
      `SELECT COUNT(*) FILTER (
                WHERE verification_status = 'verified' AND available = TRUE
              )::int AS listed,
              COUNT(*) FILTER (
                WHERE verification_status = 'verified' AND available = FALSE
              )::int AS unavailable,
              COALESCE(SUM(quantity_kg) FILTER (
                WHERE verification_status = 'verified' AND available = TRUE
              ), 0) AS listed_quantity_kg
       FROM products`,
    ),
  ]);
  const counts = statusCounts(status.rows);
  return {
    moduleId,
    stats: [
      stat('Products', sumCounts(counts)),
      stat('Pending review', counts.pending),
      stat('Listed in marketplace', Number(stock.rows[0].listed)),
      stat('Available product stock', Number(stock.rows[0].listed_quantity_kg), 'kg'),
    ],
    charts: [
      chart('Products by verification status', statusSeries(counts)),
      chart('Product submissions · last 6 months', monthly),
    ],
  };
}

async function loadMonthlyCounts(pool, table) {
  const allowedTables = new Set(['farmers', 'farms', 'products']);
  if (!allowedTables.has(table)) throw new Error('Unsupported analytics table.');
  const result = await pool.query(
    `SELECT to_char(months.month, 'YYYY-MM') AS label,
            COALESCE(records.count, 0)::int AS value
     FROM (
       SELECT generate_series(
         date_trunc('month', CURRENT_DATE) - INTERVAL '5 months',
         date_trunc('month', CURRENT_DATE),
         INTERVAL '1 month'
       ) AS month
     ) AS months
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS count
       FROM ${table}
       WHERE created_at >= months.month
         AND created_at < months.month + INTERVAL '1 month'
     ) AS records ON TRUE
     ORDER BY months.month`,
  );
  return series(result.rows);
}

function statusCounts(rows) {
  const counts = { pending: 0, verified: 0, rejected: 0 };
  for (const row of rows) {
    if (Object.hasOwn(counts, row.verification_status)) {
      counts[row.verification_status] = Number(row.count);
    }
  }
  return counts;
}

function statusSeries(counts) {
  return [
    item('Pending', counts.pending),
    item('Verified', counts.verified),
    item('Rejected', counts.rejected),
  ];
}

function series(rows) {
  return rows.map((row) => item(row.label, Number(row.value)));
}

function sumCounts(counts) {
  return counts.pending + counts.verified + counts.rejected;
}

function item(label, value) {
  return { label, value };
}

function stat(label, value, unit = '') {
  return { label, value, unit };
}

function chart(title, items) {
  return { title, items };
}

export default router;
