import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-bytes';

const { createApp } = await import('../src/app.js');

const readerId = '00000000-0000-4000-8000-000000000051';
const deniedId = '00000000-0000-4000-8000-000000000052';
const sourceReaderId = '00000000-0000-4000-8000-000000000053';
const adminId = '00000000-0000-4000-8000-000000000054';
const pendingProductId = '00000000-0000-4000-8000-000000000060';
const roles = new Map([[adminId, 'admin']]);
const productPermissions = new Map([
  [readerId, new Map([['module_product_management', new Set(['read'])]])],
  [
    sourceReaderId,
    new Map([
      ['module_product_management', new Set(['create'])],
      ['module_inventory_management', new Set(['read'])],
    ]),
  ],
]);

function createMemoryPool() {
  const publicProduct = {
    id: '00000000-0000-4000-8000-000000000059',
    product_code: 'GOCOFA-PROD-00000001',
    name: 'Grade A Cocoa',
    photo_secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/products/cocoa.jpg',
    photo_public_id: 'products/cocoa',
    source_receipt_id: '00000000-0000-4000-8000-000000000058',
    source_receipt_number: 'GOCOFA-REC-000001',
    source_transaction_id: 'GOCOFA-TXN-000001',
    origin_district: 'Kono',
    origin_chiefdom: 'Dama',
    origin_community: 'Kono Town',
    quantity_kg: '15.125',
    price_per_kg: '8.50',
    available: true,
    verification_status: 'verified',
    rejection_reason: null,
    reviewed_at: '2026-01-02T00:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    source_available_quantity_kg: '24.875',
  };
  const pendingProduct = {
    ...publicProduct,
    id: pendingProductId,
    product_code: 'GOCOFA-PROD-00000002',
    name: 'Pending Cocoa',
    verification_status: 'pending',
    rejection_reason: null,
    reviewed_at: null,
  };
  const products = [publicProduct, pendingProduct];
  const queries = [];
  const auditEvents = [];
  return {
    queries,
    auditEvents,
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('permissions.resource = $2')) {
        const actions = Array.isArray(values[2]) ? values[2] : [values[2]];
        const allowed = actions.some((action) =>
          productPermissions.get(values[0])?.get(values[1])?.has(action),
        );
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes("roles.name = 'admin'")) {
        const allowed = roles.get(values[0]) === 'admin';
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes('UPDATE products') && sql.includes("verification_status = 'pending'")) {
        const product = products.find((item) =>
          item.id === values[0] && item.verification_status === 'pending',
        );
        if (!product) return { rowCount: 0, rows: [] };
        product.verification_status = values[1];
        product.rejection_reason = values[2];
        product.reviewed_at = '2026-01-03T00:00:00.000Z';
        auditEvents.push({
          actor_user_id: values[3],
          action: 'product.reviewed',
          entity_type: 'product',
          entity_id: product.id,
          details: {
            status: product.verification_status,
            rejectionReason: product.rejection_reason,
          },
        });
        return { rowCount: 1, rows: [{ id: product.id }] };
      }
      if (sql.includes('SELECT id FROM products WHERE id = $1')) {
        const product = products.find((item) => item.id === values[0]);
        return { rowCount: product ? 1 : 0, rows: product ? [{ id: product.id }] : [] };
      }
      if (sql.includes('FROM products')) {
        const rows = products.filter((product) =>
          (values[0] === null || product.id === values[0]) &&
          (values[1] !== true || (
            product.verification_status === 'verified' &&
            product.available &&
            Number(product.quantity_kg) > 0
          )),
        );
        return {
          rowCount: rows.length,
          rows,
        };
      }
      if (sql.includes('FROM inventory_receipts AS receipts')) {
        return { rowCount: 0, rows: [] };
      }
      throw new Error(`Unexpected product test query: ${sql}`);
    },
    async connect() {
      return {
        query: (sql, values = []) => this.query(sql, values),
        release() {},
      };
    },
  };
}

function tokenFor(userId) {
  return jwt.sign({}, process.env.JWT_SECRET, {
    subject: userId,
    issuer: 'gocofa-api',
    audience: 'gocofa-app',
    expiresIn: '1h',
  });
}

async function startServer(context) {
  const pool = createMemoryPool();
  const server = createApp(pool).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { baseUrl: `http://127.0.0.1:${address.port}`, pool };
}

test('product APIs enforce product and inventory permissions', async (context) => {
  const { baseUrl } = await startServer(context);
  const readerHeaders = { Authorization: `Bearer ${tokenFor(readerId)}` };
  const sourceReaderHeaders = { Authorization: `Bearer ${tokenFor(sourceReaderId)}` };
  const deniedHeaders = { Authorization: `Bearer ${tokenFor(deniedId)}` };

  const products = await fetch(`${baseUrl}/api/products`, { headers: readerHeaders });
  assert.equal(products.status, 200);

  const deniedProducts = await fetch(`${baseUrl}/api/products`, { headers: deniedHeaders });
  assert.equal(deniedProducts.status, 403);

  const deniedSources = await fetch(`${baseUrl}/api/products/inventory-sources`, {
    headers: readerHeaders,
  });
  assert.equal(deniedSources.status, 403);

  const sources = await fetch(`${baseUrl}/api/products/inventory-sources`, {
    headers: sourceReaderHeaders,
  });
  assert.equal(sources.status, 200);
  assert.deepEqual((await sources.json()).sources, []);

  const deniedUpload = await fetch(`${baseUrl}/api/media/products/upload`, {
    method: 'POST',
    headers: deniedHeaders,
  });
  assert.equal(deniedUpload.status, 403);

  const authorizedUploadWithoutImage = await fetch(`${baseUrl}/api/media/products/upload`, {
    method: 'POST',
    headers: sourceReaderHeaders,
  });
  assert.equal(authorizedUploadWithoutImage.status, 400);
});

test('product reviews are audited atomically and cannot be repeated', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const endpoint = `${baseUrl}/api/products/${pendingProductId}/review`;
  const headers = {
    Authorization: `Bearer ${tokenFor(adminId)}`,
    'Content-Type': 'application/json',
  };

  const response = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ status: 'rejected', rejectionReason: 'Photo needs replacement.' }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).product.verificationStatus, 'rejected');
  assert.equal(pool.auditEvents.length, 1);
  assert.equal(pool.auditEvents[0].action, 'product.reviewed');
  assert.deepEqual(pool.auditEvents[0].details, {
    status: 'rejected',
    rejectionReason: 'Photo needs replacement.',
  });

  const repeatedReview = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ status: 'verified' }),
  });
  assert.equal(repeatedReview.status, 409);
  assert.equal(pool.auditEvents.length, 1);
});

test('public Marketplace returns only approved available products without purchase identifiers', async (context) => {
  const { baseUrl, pool } = await startServer(context);
  const response = await fetch(`${baseUrl}/api/marketplace/products`);

  assert.equal(response.status, 200);
  const { products } = await response.json();
  assert.deepEqual(products, [{
    productCode: 'GOCOFA-PROD-00000001',
    name: 'Grade A Cocoa',
    photo: {
      secureUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/products/cocoa.jpg',
      publicId: 'products/cocoa',
    },
    originDistrict: 'Kono',
    originChiefdom: 'Dama',
    originCommunity: 'Kono Town',
    quantityKg: 15.125,
    pricePerKg: 8.5,
    available: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  }]);

  const catalogueQuery = pool.queries.find(({ values }) => values[1] === true);
  assert.ok(catalogueQuery);
  assert.match(catalogueQuery.sql, /verification_status = 'verified'/);
  assert.match(catalogueQuery.sql, /products\.available = TRUE/);
  assert.equal('sourceTransactionId' in products[0], false);
  assert.equal('sourceReceiptNumber' in products[0], false);
});
