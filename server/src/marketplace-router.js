import { Router } from 'express';

import { queryProducts, toMarketplaceProductResponse } from './product-router.js';

const router = Router();

router.get('/products', async (request, response) => {
  const products = await queryProducts(request.app.locals.pool, null, true);
  return response.json({ products: products.map(toMarketplaceProductResponse) });
});

export default router;
