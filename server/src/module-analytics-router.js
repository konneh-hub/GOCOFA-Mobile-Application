import { Router } from 'express';

import { cacheResponse } from './cache.js';
import { requireAuth, requirePermission } from './middleware/auth.js';

const router = Router();
export const reportRouter = Router();

reportRouter.get(
  '/',
  requireAuth,
  requirePermission('module_report_analytics', 'read'),
  async (request, response) => {
    if (request.query.format !== undefined && request.query.format !== 'json' && request.query.format !== 'csv') {
      return response.status(400).json({ error: 'format must be json or csv.' });
    }
    const report = await loadOperationalReport(request.app.locals.pool);
    if (request.query.format === 'csv') {
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader('Content-Disposition', 'attachment; filename="gocofa-operational-report.csv"');
      return response.send(toReportCsv(report));
    }
    return response.json(report);
  },
);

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

async function loadOperationalReport(pool) {
  const [
    farmers,
    farms,
    purchases,
    inventory,
    products,
    customers,
    orders,
    monthlyPurchases,
  ] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE verification_status = 'verified')::int AS verified,
              COUNT(*) FILTER (WHERE verification_status = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE verification_status = 'rejected')::int AS rejected
       FROM farmers`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE verification_status = 'verified')::int AS verified,
              COALESCE(SUM(area_hectares), 0) AS area_hectares
       FROM farms`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE verification_status = 'verified')::int AS verified,
              COUNT(*) FILTER (WHERE verification_status = 'pending')::int AS pending,
              COALESCE(SUM(quantity_kg), 0) AS quantity_kg
       FROM cocoa_purchases`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS receipts,
              COALESCE(SUM(purchases.quantity_kg), 0) AS quantity_kg
       FROM inventory_receipts AS receipts
       JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE verification_status = 'verified')::int AS verified,
              COUNT(*) FILTER (
                WHERE verification_status = 'verified' AND available = TRUE
              )::int AS listed,
              COALESCE(SUM(quantity_kg - fulfilled_quantity_kg) FILTER (
                WHERE verification_status = 'verified' AND available = TRUE
              ), 0) AS remaining_quantity_kg
       FROM products`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total
       FROM users
       JOIN roles ON roles.id = users.role_id
       WHERE roles.name = 'user'`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
              COUNT(*) FILTER (WHERE status = 'fulfilled')::int AS fulfilled,
              COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
              COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
       FROM marketplace_order_requests`,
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

  const farmer = farmers.rows[0];
  const farm = farms.rows[0];
  const purchase = purchases.rows[0];
  const stock = inventory.rows[0];
  const product = products.rows[0];
  const customer = customers.rows[0];
  const order = orders.rows[0];

  return {
    generatedAt: new Date().toISOString(),
    stats: [
      stat('Registered farmers', Number(farmer.total)),
      stat('Mapped farms', Number(farm.total)),
      stat('Mapped area', Number(farm.area_hectares), 'ha'),
      stat('Cocoa purchases', Number(purchase.quantity_kg), 'kg'),
      stat('Inventory receipts', Number(stock.receipts)),
      stat('Verified products', Number(product.verified)),
      stat('Marketplace stock', Number(product.remaining_quantity_kg), 'kg'),
      stat('Registered customers', Number(customer.total)),
      stat('Marketplace orders', Number(order.total)),
    ],
    charts: [
      chart('Farmer verification', [
        item('Verified', Number(farmer.verified)),
        item('Pending', Number(farmer.pending)),
        item('Rejected', Number(farmer.rejected)),
      ]),
      chart('Purchase status', [
        item('Verified', Number(purchase.verified)),
        item('Pending', Number(purchase.pending)),
      ]),
      chart('Marketplace order status', [
        item('Pending', Number(order.pending)),
        item('Confirmed', Number(order.confirmed)),
        item('Fulfilled', Number(order.fulfilled)),
        item('Rejected', Number(order.rejected)),
        item('Cancelled', Number(order.cancelled)),
      ]),
      chart('Cocoa purchased · last 6 months', series(monthlyPurchases.rows)),
    ],
  };
}

function toReportCsv(report) {
  const rows = [['section', 'label', 'value', 'unit']];
  for (const statItem of report.stats) {
    rows.push(['stat', statItem.label, String(statItem.value), statItem.unit]);
  }
  for (const chartItem of report.charts) {
    for (const chartValue of chartItem.items) {
      rows.push(['chart', `${chartItem.title} - ${chartValue.label}`, String(chartValue.value), '']);
    }
  }
  return `${rows.map((row) => row.map(csvValue).join(',')).join('\n')}\n`;
}

function csvValue(value) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export default router;
