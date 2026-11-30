import { Router } from 'express';

import { config } from './config.js';
import { requireAuth, requirePermission } from './middleware/auth.js';
import { parseFarmerInput, ValidationError } from './validation.js';

const router = Router();
const moduleResource = 'module_farmer_management';

router.use(requireAuth);

router.get('/provinces', requirePermission(moduleResource, 'read'), async (request, response) => {
  const result = await request.app.locals.pool.query(
    'SELECT id, name FROM provinces ORDER BY sort_order, name',
  );
  return response.json({
    provinces: result.rows.map((province) => ({
      id: province.id,
      name: province.name,
    })),
  });
});

router.get(
  '/provinces/:provinceId/chiefdoms',
  requirePermission(moduleResource, 'read'),
  async (request, response) => {
    const provinceId = Number(request.params.provinceId);
    if (!Number.isSafeInteger(provinceId) || provinceId < 1) {
      return response.status(400).json({ error: 'provinceId must be a positive integer.' });
    }

    const result = await request.app.locals.pool.query(
      `SELECT id, province_id, name
       FROM chiefdoms
       WHERE province_id = $1
       ORDER BY name`,
      [provinceId],
    );
    return response.json({
      chiefdoms: result.rows.map((chiefdom) => ({
        id: chiefdom.id,
        provinceId: chiefdom.province_id,
        name: chiefdom.name,
      })),
    });
  },
);

router.get('/', requirePermission(moduleResource, 'read'), async (request, response) => {
  const result = await request.app.locals.pool.query(
    `SELECT farmers.id, farmers.full_name, farmers.phone_number,
            farmers.community, farmers.profile_photo_url,
            farmers.profile_photo_public_id, farmers.cooperative_name,
            farmers.created_at, provinces.id AS province_id,
            provinces.name AS province_name, chiefdoms.id AS chiefdom_id,
            chiefdoms.name AS chiefdom_name
     FROM farmers
     JOIN provinces ON provinces.id = farmers.province_id
     JOIN chiefdoms
       ON chiefdoms.id = farmers.chiefdom_id
      AND chiefdoms.province_id = farmers.province_id
     ORDER BY farmers.created_at DESC
     LIMIT 200`,
  );
  return response.json({ farmers: result.rows.map(toFarmerResponse) });
});

router.post('/', requirePermission(moduleResource, 'create'), async (request, response) => {
  let input;
  try {
    input = parseFarmerInput(request.body, config.cloudinary.cloudName);
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    throw error;
  }

  const result = await request.app.locals.pool.query(
    `WITH selected AS (
       SELECT provinces.id AS province_id, chiefdoms.id AS chiefdom_id
       FROM provinces
       JOIN chiefdoms ON chiefdoms.province_id = provinces.id
       WHERE provinces.id = $3 AND chiefdoms.id = $4
     ),
     inserted AS (
       INSERT INTO farmers (
         full_name, phone_number, province_id, chiefdom_id, community,
         profile_photo_url, profile_photo_public_id, cooperative_name, registered_by
       )
       SELECT $1, $2, selected.province_id, selected.chiefdom_id, $5, $6, $7, $8, $9
       FROM selected
       RETURNING id, full_name, phone_number, province_id, chiefdom_id, community,
                 profile_photo_url, profile_photo_public_id, cooperative_name, created_at
     )
     SELECT inserted.*, provinces.name AS province_name, chiefdoms.name AS chiefdom_name
     FROM inserted
     JOIN provinces ON provinces.id = inserted.province_id
     JOIN chiefdoms
       ON chiefdoms.id = inserted.chiefdom_id
      AND chiefdoms.province_id = inserted.province_id`,
    [
      input.fullName,
      input.phoneNumber,
      input.provinceId,
      input.chiefdomId,
      input.community,
      input.profilePhotoUrl,
      input.profilePhotoPublicId,
      input.cooperativeName,
      request.auth.userId,
    ],
  );

  if (result.rowCount === 0) {
    return response.status(400).json({
      error: 'The selected chiefdom does not belong to the selected province.',
    });
  }

  return response.status(201).json({ farmer: toFarmerResponse(result.rows[0]) });
});

function toFarmerResponse(farmer) {
  return {
    id: farmer.id,
    fullName: farmer.full_name,
    phoneNumber: farmer.phone_number,
    provinceId: farmer.province_id,
    provinceName: farmer.province_name,
    chiefdomId: farmer.chiefdom_id,
    chiefdomName: farmer.chiefdom_name,
    community: farmer.community,
    profilePhotoUrl: farmer.profile_photo_url,
    profilePhotoPublicId: farmer.profile_photo_public_id,
    cooperativeName: farmer.cooperative_name,
    createdAt: farmer.created_at,
  };
}

export default router;
