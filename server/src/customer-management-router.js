import { Router } from 'express';

import { requireAuth, requirePermission } from './middleware/auth.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 25 : Number(query.pageSize);
  if (!Number.isSafeInteger(page) || page < 1 ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return null;
  }
  return { page, pageSize, offset: (page - 1) * pageSize };
}

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission('module_customer_management', 'read'),
  async (request, response) => {
    const pagination = parsePagination(request.query);
    if (!pagination) {
      return response.status(400).json({
        error: 'page must be positive and pageSize must be between 1 and 100.',
      });
    }

    const search = typeof request.query.search === 'string'
      ? request.query.search.trim().slice(0, 120)
      : '';
    const values = search
      ? [`%${search.replace(/[\\%_]/g, '\\const values = [`%${search.replace(/[\\%_]/g, '\\$&')}%`];')}%`]
      : [];
    const where = search
      ? 'AND (users.full_name ILIKE $1 OR users.email ILIKE $1 OR users.phone ILIKE $1)'
      : '';
    const countResult = await request.app.locals.pool.query(
      `SELECT COUNT(*)::INTEGER AS total
       FROM users
       JOIN roles ON roles.id = users.role_id
       WHERE roles.name = 'user' ${where}`,
      values,
    );
    const listValues = [...values, pagination.pageSize, pagination.offset];
    const result = await request.app.locals.pool.query(
      `SELECT users.id, users.full_name, users.email, users.phone,
              users.profile_photo_secure_url, users.created_at, users.updated_at,
              COUNT(DISTINCT orders.id)::INTEGER AS order_count,
              MAX(orders.created_at) AS last_order_at,
              COALESCE(SUM(orders.total_cost) FILTER (
                WHERE orders.status = 'confirmed'
              ), 0)::NUMERIC(14, 2) AS confirmed_order_value
       FROM users
       JOIN roles ON roles.id = users.role_id
       LEFT JOIN marketplace_order_requests AS orders ON orders.buyer_id = users.id
       WHERE roles.name = 'user' ${where}
       GROUP BY users.id
       ORDER BY users.created_at DESC, users.full_name
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return response.json({
      customers: result.rows.map((customer) => ({
        id: customer.id,
        fullName: customer.full_name,
        email: customer.email,
        phone: customer.phone,
        profilePhotoUrl: customer.profile_photo_secure_url,
        orderCount: customer.order_count,
        lastOrderAt: customer.last_order_at,
        confirmedOrderValue: Number(customer.confirmed_order_value),
        createdAt: customer.created_at,
        updatedAt: customer.updated_at,
      })),
      pagination: {
        page: pagination.page,
        pageSize: pagination.pageSize,
        total: Number(countResult.rows[0].total),
        totalPages: Math.ceil(Number(countResult.rows[0].total) / pagination.pageSize),
      },
    });
  },
);

router.get(
  '/:customerId',
  requirePermission('module_customer_management', 'read'),
  async (request, response) => {
    if (!uuidPattern.test(request.params.customerId)) {
      return response.status(400).json({ error: 'customerId must be a valid UUID.' });
    }

    const result = await request.app.locals.pool.query(
      `SELECT users.id, users.full_name, users.email, users.phone,
              users.profile_photo_secure_url, users.created_at, users.updated_at
       FROM users
       JOIN roles ON roles.id = users.role_id
       WHERE users.id = $1 AND roles.name = 'user'`,
      [request.params.customerId],
    );
    if (result.rowCount === 0) {
      return response.status(404).json({ error: 'Customer not found.' });
    }

    const orders = await request.app.locals.pool.query(
      `SELECT order_number, product_code, product_name, quantity_kg,
              price_per_kg, total_cost, status, created_at, reviewed_at,
              rejection_reason
       FROM marketplace_order_requests
       WHERE buyer_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [request.params.customerId],
    );
    const customer = result.rows[0];

    return response.json({
      customer: {
        id: customer.id,
        fullName: customer.full_name,
        email: customer.email,
        phone: customer.phone,
        profilePhotoUrl: customer.profile_photo_secure_url,
        createdAt: customer.created_at,
        updatedAt: customer.updated_at,
      },
      orders: orders.rows.map((order) => ({
        orderNumber: order.order_number,
        productCode: order.product_code,
        productName: order.product_name,
        quantityKg: Number(order.quantity_kg),
        pricePerKg: Number(order.price_per_kg),
        totalCost: Number(order.total_cost),
        status: order.status,
        createdAt: order.created_at,
        reviewedAt: order.reviewed_at,
        rejectionReason: order.rejection_reason,
      })),
    });
  },
);

export default router;
