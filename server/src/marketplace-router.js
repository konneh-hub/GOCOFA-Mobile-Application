import { Router } from 'express';

import { queryProducts, toMarketplaceProductResponse } from './product-router.js';
import { requireAuth } from './middleware/auth.js';
import { parseMarketplaceOrderInput, ValidationError } from './validation.js';

const router = Router();

router.get('/products', async (request, response) => {
  const products = await queryProducts(request.app.locals.pool, null, true);
  return response.json({ products: products.map(toMarketplaceProductResponse) });
});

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
      `SELECT id, product_code, name, quantity_kg, price_per_kg
       FROM products
       WHERE product_code = $1
         AND verification_status = 'verified'
         AND available = TRUE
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
