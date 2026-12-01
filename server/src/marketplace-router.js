import { Router } from 'express';

import { queryProducts, toMarketplaceProductResponse } from './product-router.js';
import { requireAuth, requirePermission } from './middleware/auth.js';
import {
  parseMarketplaceOrderInput,
  parseMarketplaceOrderReviewInput,
  ValidationError,
} from './validation.js';

const router = Router();
const orderManagementResource = 'module_order_management';

function toOrderResponse(order) {
  return {
    orderNumber: order.order_number,
    productCode: order.product_code,
    productName: order.product_name,
    quantityKg: Number(order.quantity_kg),
    pricePerKg: Number(order.price_per_kg),
    totalCost: Number(order.total_cost),
    status: order.status,
    buyerName: order.buyer_name,
    buyerEmail: order.buyer_email,
    buyerPhone: order.buyer_phone,
    createdAt: order.created_at,
    reviewedAt: order.reviewed_at,
    reviewedByName: order.reviewed_by_name,
    rejectionReason: order.rejection_reason,
  };
}

async function getOrder(pool, orderNumber) {
  const result = await pool.query(
    `SELECT orders.order_number, orders.product_code, orders.product_name,
            orders.quantity_kg, orders.price_per_kg, orders.total_cost,
            orders.status, orders.created_at, orders.reviewed_at,
            orders.rejection_reason,
            buyers.full_name AS buyer_name, buyers.email AS buyer_email,
            buyers.phone AS buyer_phone,
            reviewers.full_name AS reviewed_by_name
     FROM marketplace_order_requests AS orders
     JOIN users AS buyers ON buyers.id = orders.buyer_id
     LEFT JOIN users AS reviewers ON reviewers.id = orders.reviewed_by
     WHERE orders.order_number = $1`,
    [orderNumber],
  );
  return result.rows[0] ?? null;
}

router.get(
  '/orders',
  requireAuth,
  requirePermission(orderManagementResource, 'read'),
  async (request, response) => {
    const result = await request.app.locals.pool.query(
      `SELECT orders.order_number, orders.product_code, orders.product_name,
              orders.quantity_kg, orders.price_per_kg, orders.total_cost,
              orders.status, orders.created_at, orders.reviewed_at,
              orders.rejection_reason,
              buyers.full_name AS buyer_name, buyers.email AS buyer_email,
              buyers.phone AS buyer_phone,
              reviewers.full_name AS reviewed_by_name
       FROM marketplace_order_requests AS orders
       JOIN users AS buyers ON buyers.id = orders.buyer_id
       LEFT JOIN users AS reviewers ON reviewers.id = orders.reviewed_by
       ORDER BY CASE orders.status
                  WHEN 'pending' THEN 0
                  WHEN 'confirmed' THEN 1
                  ELSE 2
                END,
                orders.created_at DESC
       LIMIT 500`,
    );
    return response.json({ orders: result.rows.map(toOrderResponse) });
  },
);

router.get('/products', async (request, response) => {
  const products = await queryProducts(request.app.locals.pool, null, true);
  return response.json({ products: products.map(toMarketplaceProductResponse) });
});

router.put(
  '/orders/:orderNumber/review',
  requireAuth,
  requirePermission(orderManagementResource, 'update'),
  async (request, response) => {
    const orderNumber = request.params.orderNumber;
    if (!/^GOCOFA-ORD-\d{8,}$/.test(orderNumber)) {
      return response.status(400).json({ error: 'orderNumber must be a valid Marketplace order number.' });
    }

    let input;
    try {
      input = parseMarketplaceOrderReviewInput(request.body);
    } catch (error) {
      if (error instanceof ValidationError) {
        return response.status(400).json({ error: error.message });
      }
      throw error;
    }

    const client = await request.app.locals.pool.connect();
    try {
      await client.query('BEGIN');
      const orderResult = await client.query(
        `SELECT id, product_id, quantity_kg, status
         FROM marketplace_order_requests
         WHERE order_number = $1
         FOR UPDATE`,
        [orderNumber],
      );
      if (orderResult.rowCount === 0) {
        await client.query('ROLLBACK');
        return response.status(404).json({ error: 'Marketplace order not found.' });
      }

      const order = orderResult.rows[0];
      if (order.status !== 'pending') {
        await client.query('ROLLBACK');
        return response.status(409).json({ error: 'This Marketplace order has already been reviewed.' });
      }

      if (input.status === 'confirmed') {
        const productResult = await client.query(
          `SELECT quantity_kg, fulfilled_quantity_kg, available, verification_status
           FROM products
           WHERE id = $1
           FOR UPDATE`,
          [order.product_id],
        );
        const product = productResult.rows[0];
        const remainingQuantity = product
          ? Number(product.quantity_kg) - Number(product.fulfilled_quantity_kg)
          : 0;
        if (
          !product ||
          product.verification_status !== 'verified' ||
          !product.available ||
          Number(order.quantity_kg) > remainingQuantity + 0.0000001
        ) {
          await client.query('ROLLBACK');
          return response.status(409).json({
            error: `This order cannot be confirmed because only ${Math.max(0, remainingQuantity).toFixed(3)} kg remains available.`,
          });
        }

        await client.query(
          `UPDATE products
           SET fulfilled_quantity_kg = fulfilled_quantity_kg + $2::numeric,
               available = CASE
                 WHEN fulfilled_quantity_kg + $2::numeric >= quantity_kg THEN FALSE
                 ELSE available
               END
           WHERE id = $1`,
          [order.product_id, order.quantity_kg],
        );
      }

      await client.query(
        `UPDATE marketplace_order_requests
         SET status = $2,
             reviewed_by = $3,
             reviewed_at = NOW(),
             rejection_reason = $4
         WHERE id = $1`,
        [order.id, input.status, request.auth.userId, input.rejectionReason],
      );
      const reviewedOrder = await getOrder(client, orderNumber);
      await client.query('COMMIT');

      return response.json({ order: toOrderResponse(reviewedOrder) });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },
);

router.post('/orders', requireAuth, async (request, response) => {
  let input;
  try {
    input = parseMarketplaceOrderInput(request.body);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');

    const buyer = await client.query(
      `SELECT roles.name AS role_name
       FROM users
       JOIN roles ON roles.id = users.role_id
       WHERE users.id = $1
       FOR UPDATE OF users`,
      [request.auth.userId],
    );
    if (buyer.rows[0]?.role_name !== 'user') {
      await client.query('ROLLBACK');
      return response.status(403).json({
        error: 'Only registered user accounts may place Marketplace orders.',
      });
    }

    const productResult = await client.query(
      `SELECT id, product_code, name,
              quantity_kg - fulfilled_quantity_kg AS quantity_kg,
              price_per_kg
       FROM products
       WHERE product_code = $1
         AND verification_status = 'verified'
         AND available = TRUE
         AND quantity_kg > fulfilled_quantity_kg
       FOR UPDATE`,
      [input.productCode],
    );
    if (productResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'This Marketplace product is no longer available.' });
    }

    const product = productResult.rows[0];
    if (Number(input.quantityKg) > Number(product.quantity_kg) + 0.0000001) {
      await client.query('ROLLBACK');
      return response.status(409).json({
        error: `Only ${Number(product.quantity_kg).toFixed(3)} kg is currently available.`,
      });
    }

    const orderResult = await client.query(
      `INSERT INTO marketplace_order_requests (
         buyer_id, product_id, product_code, product_name,
         quantity_kg, price_per_kg, total_cost
       )
       VALUES ($1, $2, $3, $4, $5, $6, ROUND($5::numeric * $6::numeric, 2))
       RETURNING order_number, product_code, product_name, quantity_kg,
                 price_per_kg, total_cost, status, created_at`,
      [
        request.auth.userId,
        product.id,
        product.product_code,
        product.name,
        input.quantityKg,
        product.price_per_kg,
      ],
    );
    await client.query('COMMIT');

    const order = orderResult.rows[0];
      return response.status(201).json({
        order: {
          orderNumber: order.order_number,
          productCode: order.product_code,
          productName: order.product_name,
          quantityKg: Number(order.quantity_kg),
          pricePerKg: Number(order.price_per_kg),
          totalCost: Number(order.total_cost),
          status: order.status,
          createdAt: order.created_at,
        },
      });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

export default router;
