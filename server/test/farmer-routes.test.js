import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import test from 'node:test';

process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-bytes';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-api-key';
process.env.CLOUDINARY_API_SECRET = 'test-api-secret';

const { createApp } = await import('../src/app.js');

const readerId = '00000000-0000-4000-8000-000000000021';
const creatorId = '00000000-0000-4000-8000-000000000022';
const deniedId = '00000000-0000-4000-8000-000000000023';
const provinceRows = [
  { id: 1, name: 'Eastern Province' },
  { id: 2, name: 'Northern Province' },
];
const chiefdomRows = [
  { id: 10, province_id: 1, name: 'Dama' },
  { id: 11, province_id: 1, name: 'Dea' },
  { id: 20, province_id: 2, name: 'Biriwa' },
];

function createMemoryPool() {
  const permissions = new Map([
    [readerId, new Set(['read'])],
    [creatorId, new Set(['read', 'create'])],
    [deniedId, new Set()],
  ]);
  const farmers = [];
  return {
    async query(sql, values = []) {
      if (sql.includes('permissions.resource = $2')) {
        const allowed = permissions.get(values[0])?.has(values[2]) ?? false;
        return { rowCount: allowed ? 1 : 0, rows: allowed ? [{}] : [] };
      }
      if (sql.includes('SELECT id, name FROM provinces')) {
        return { rowCount: provinceRows.length, rows: provinceRows };
      }
      if (sql.includes('FROM chiefdoms') && sql.includes('WHERE province_id = $1')) {
        const rows = chiefdomRows.filter((chiefdom) => chiefdom.province_id === values[0]);
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('WITH selected AS')) {
        const [fullName, phoneNumber, provinceId, chiefdomId, community, photoUrl, publicId, cooperativeName] = values;
        const province = provinceRows.find((item) => item.id === provinceId);
        const chiefdom = chiefdomRows.find(
          (item) => item.id === chiefdomId && item.province_id === provinceId,
        );
        if (!province || !chiefdom) return { rowCount: 0, rows: [] };
        const farmer = {
          id: '00000000-0000-4000-8000-000000000099',
          full_name: fullName,
          phone_number: phoneNumber,
          province_id: provinceId,
          province_name: province.name,
          chiefdom_id: chiefdomId,
          chiefdom_name: chiefdom.name,
          community,
          profile_photo_url: photoUrl,
          profile_photo_public_id: publicId,
          cooperative_name: cooperativeName,
          created_at: '2026-01-01T00:00:00.000Z',
        };
        farmers.unshift(farmer);
        return { rowCount: 1, rows: [farmer] };
      }
      if (sql.includes('FROM farmers')) {
        return { rowCount: farmers.length, rows: farmers };
      }
      throw new Error('Unexpected query in farmer test database.');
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

async function startServer(context, pool = createMemoryPool()) {
  const server = createApp(pool).listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { baseUrl: `http://127.0.0.1:${address.port}`, pool };
}

const validFarmer = {
  fullName: 'Ada Lovelace',
  phoneNumber: '+23276123456',
  provinceId: 1,
  chiefdomId: 10,
  community: 'Kono',
  profilePhotoUrl: 'https://res.cloudinary.com/test-cloud/image/upload/v1/farmer.jpg',
  profilePhotoPublicId: 'farmer',
  cooperativeName: 'Cocoa Co-op',
};

test('province and chiefdom lookups require read permission and filter by province', async (context) => {
  const { baseUrl } = await startServer(context);
  const headers = { Authorization: `Bearer ${tokenFor(readerId)}` };

  const provincesResponse = await fetch(`${baseUrl}/api/farmers/provinces`, { headers });
  assert.equal(provincesResponse.status, 200);
  assert.deepEqual((await provincesResponse.json()).provinces, provinceRows);

  const chiefdomsResponse = await fetch(
    `${baseUrl}/api/farmers/provinces/1/chiefdoms`,
    { headers },
  );
  assert.equal(chiefdomsResponse.status, 200);
  assert.deepEqual(
    (await chiefdomsResponse.json()).chiefdoms.map(({ id, name }) => ({ id, name })),
    [{ id: 10, name: 'Dama' }, { id: 11, name: 'Dea' }],
  );

  const denied = await fetch(`${baseUrl}/api/farmers/provinces`, {
    headers: { Authorization: `Bearer ${tokenFor(deniedId)}` },
  });
  assert.equal(denied.status, 403);
});

test('farmer creation validates province-chiefdom membership and saves authorized records', async (context) => {
  const { baseUrl } = await startServer(context);
  const headers = {
    Authorization: `Bearer ${tokenFor(creatorId)}`,
    'Content-Type': 'application/json',
  };

  const mismatch = await fetch(`${baseUrl}/api/farmers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...validFarmer, provinceId: 2 }),
  });
  assert.equal(mismatch.status, 400);
  assert.match((await mismatch.json()).error, /does not belong/);

  const invalid = await fetch(`${baseUrl}/api/farmers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...validFarmer, phoneNumber: '076123456' }),
  });
  assert.equal(invalid.status, 400);

  const created = await fetch(`${baseUrl}/api/farmers`, {
    method: 'POST',
    headers,
    body: JSON.stringify(validFarmer),
  });
  assert.equal(created.status, 201);
  assert.deepEqual((await created.json()).farmer, {
    id: '00000000-0000-4000-8000-000000000099',
    fullName: 'Ada Lovelace',
    phoneNumber: '+23276123456',
    provinceId: 1,
    provinceName: 'Eastern Province',
    chiefdomId: 10,
    chiefdomName: 'Dama',
    community: 'Kono',
    profilePhotoUrl: validFarmer.profilePhotoUrl,
    profilePhotoPublicId: 'farmer',
    cooperativeName: 'Cocoa Co-op',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
});

test('image uploads require farmer create permission and an image file', async (context) => {
  const { baseUrl } = await startServer(context);
  const denied = await fetch(`${baseUrl}/api/media/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenFor(deniedId)}` },
  });
  assert.equal(denied.status, 403);

  const missingFile = await fetch(`${baseUrl}/api/media/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenFor(creatorId)}` },
  });
  assert.equal(missingFile.status, 400);
  assert.match((await missingFile.json()).error, /image file/);
});
