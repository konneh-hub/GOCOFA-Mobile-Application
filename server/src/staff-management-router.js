import { Router } from 'express';

import { requireAuth, requirePermission } from './middleware/auth.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const codePattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/;

function parseStaffInput(body, includeSpecialization) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'A valid request body is required.' };
  }

  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const employeeCode = typeof body.employeeCode === 'string'
    ? body.employeeCode.trim().toUpperCase()
    : '';
  const assignedArea = body.assignedArea == null ? null : String(body.assignedArea).trim();
  const notes = body.notes == null ? null : String(body.notes).trim();
  const status = body.status ?? 'active';
  const provinceId = body.provinceId == null ? null : Number(body.provinceId);
  const chiefdomId = body.chiefdomId == null ? null : Number(body.chiefdomId);
  const specialization = body.specialization == null
    ? null
    : String(body.specialization).trim();

  if (!uuidPattern.test(userId)) return { error: 'userId must be a valid UUID.' };
  if (!codePattern.test(employeeCode)) {
    return { error: 'employeeCode must contain 2 to 40 valid characters.' };
  }
  if (!['active', 'inactive'].includes(status)) {
    return { error: 'status must be active or inactive.' };
  }
  if ((provinceId === null) !== (chiefdomId === null)) {
    return { error: 'Select both provinceId and chiefdomId, or leave both empty.' };
  }
  if (
    (provinceId !== null && (!Number.isSafeInteger(provinceId) || provinceId < 1)) ||
    (chiefdomId !== null && (!Number.isSafeInteger(chiefdomId) || chiefdomId < 1))
  ) {
    return { error: 'Province and chiefdom identifiers must be positive integers.' };
  }
  if (assignedArea !== null && (assignedArea.length === 0 || assignedArea.length > 160)) {
    return { error: 'assignedArea must be between 1 and 160 characters.' };
  }
  if (notes !== null && notes.length > 1000) {
    return { error: 'notes cannot exceed 1000 characters.' };
  }
  if (includeSpecialization && specialization !== null &&
      (specialization.length === 0 || specialization.length > 120)) {
    return { error: 'specialization must be between 1 and 120 characters.' };
  }

  return {
    value: {
      userId,
      employeeCode,
      provinceId,
      chiefdomId,
      assignedArea,
      specialization: includeSpecialization ? specialization : null,
      status,
      notes,
    },
  };
}

function toStaffProfile(row, includeSpecialization) {
  return {
    id: row.id,
    userId: row.user_id,
    employeeCode: row.employee_code,
    provinceId: row.province_id,
    chiefdomId: row.chiefdom_id,
    assignedArea: row.assigned_area,
    ...(includeSpecialization ? { specialization: row.specialization } : {}),
    status: row.status,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createStaffRouter({
  table,
  resource,
  role,
  includeSpecialization = false,
}) {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requirePermission(resource, 'read'),
    async (request, response) => {
      const status = request.query.status;
      if (status !== undefined && !['active', 'inactive'].includes(status)) {
        return response.status(400).json({ error: 'status must be active or inactive.' });
      }

      const values = [];
      const filters = [];
      if (status) {
        values.push(status);
        filters.push(`profiles.status = $${values.length}`);
      }

      const result = await request.app.locals.pool.query(
        `SELECT profiles.id, profiles.user_id, profiles.employee_code,
                profiles.province_id, provinces.name AS province_name,
                profiles.chiefdom_id, chiefdoms.name AS chiefdom_name,
                profiles.assigned_area, profiles.status, profiles.notes,
                ${includeSpecialization ? 'profiles.specialization,' : ''}
                profiles.created_at, profiles.updated_at,
                users.full_name, users.email, users.phone
         FROM ${table} AS profiles
         JOIN users ON users.id = profiles.user_id
         LEFT JOIN provinces ON provinces.id = profiles.province_id
         LEFT JOIN chiefdoms
           ON chiefdoms.id = profiles.chiefdom_id
          AND chiefdoms.province_id = profiles.province_id
         ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
         ORDER BY profiles.created_at DESC, users.full_name
         LIMIT 250`,
        values,
      );

      return response.json({
        staff: result.rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          fullName: row.full_name,
          email: row.email,
          phone: row.phone,
          employeeCode: row.employee_code,
          province: row.province_id
            ? { id: row.province_id, name: row.province_name }
            : null,
          chiefdom: row.chiefdom_id
            ? { id: row.chiefdom_id, name: row.chiefdom_name }
            : null,
          assignedArea: row.assigned_area,
          ...(includeSpecialization ? { specialization: row.specialization } : {}),
          status: row.status,
          notes: row.notes,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      });
    },
  );

  router.post(
    '/',
    requirePermission(resource, 'create'),
    async (request, response) => {
      const parsed = parseStaffInput(request.body, includeSpecialization);
      if (parsed.error) return response.status(400).json({ error: parsed.error });
      const input = parsed.value;

      try {
        const result = await request.app.locals.pool.query(
          `INSERT INTO ${table} (
             user_id, employee_code, province_id, chiefdom_id,
             assigned_area, ${includeSpecialization ? 'specialization,' : ''}
             status, notes, created_by
           )
           SELECT users.id, $2, $3, $4, $5,
                  ${includeSpecialization ? '$6,' : ''}
                  ${includeSpecialization ? '$7, $8, $9' : '$6, $7, $8'}
           FROM users
           JOIN roles ON roles.id = users.role_id
           WHERE users.id = $1 AND roles.name = ${includeSpecialization ? 10 : 9}
           RETURNING id, user_id, employee_code, province_id, chiefdom_id,
                     assigned_area, ${includeSpecialization ? 'specialization,' : ''}
                     status, notes, created_at, updated_at`,
          includeSpecialization
            ? [
                input.userId, input.employeeCode, input.provinceId,
                input.chiefdomId, input.assignedArea, input.specialization,
                input.status, input.notes, request.auth.userId, role,
              ]
            : [
                input.userId, input.employeeCode, input.provinceId,
                input.chiefdomId, input.assignedArea, input.status,
                input.notes, request.auth.userId, role,
              ],
        );

        if (result.rowCount === 0) {
          return response.status(400).json({
            error: `Select an existing account with the ${role} role.`,
          });
        }
        return response.status(201).json({
          profile: toStaffProfile(result.rows[0], includeSpecialization),
        });
      } catch (error) {
        if (error.code === '23505') {
          return response.status(409).json({
            error: 'This account or employee code already has a staff profile.',
          });
        }
        if (error.code === '23503' || error.code === '23514') {
          return response.status(400).json({
            error: 'The selected province and chiefdom assignment is invalid.',
          });
        }
        throw error;
      }
    },
  );

  router.put(
    '/:profileId',
    requirePermission(resource, 'update'),
    async (request, response) => {
      if (!uuidPattern.test(request.params.profileId)) {
        return response.status(400).json({ error: 'profileId must be a valid UUID.' });
      }

      const parsed = parseStaffInput(request.body, includeSpecialization);
      if (parsed.error) return response.status(400).json({ error: parsed.error });
      const input = parsed.value;

      try {
        const result = await request.app.locals.pool.query(
          `UPDATE ${table}
           SET employee_code = $2,
               province_id = $3,
               chiefdom_id = $4,
               assigned_area = $5,
               ${includeSpecialization ? 'specialization = $6,' : ''}
               status = $${includeSpecialization ? 7 : 6},
               notes = $${includeSpecialization ? 8 : 7}
           WHERE id = $1
           RETURNING id, user_id, employee_code, province_id, chiefdom_id,
                     assigned_area, ${includeSpecialization ? 'specialization,' : ''}
                     status, notes, created_at, updated_at`,
          includeSpecialization
            ? [
                request.params.profileId, input.employeeCode, input.provinceId,
                input.chiefdomId, input.assignedArea, input.specialization,
                input.status, input.notes,
              ]
            : [
                request.params.profileId, input.employeeCode, input.provinceId,
                input.chiefdomId, input.assignedArea, input.status, input.notes,
              ],
        );
        if (result.rowCount === 0) {
          return response.status(404).json({ error: 'Staff profile not found.' });
        }
        return response.json({
          profile: toStaffProfile(result.rows[0], includeSpecialization),
        });
      } catch (error) {
        if (error.code === '23505') {
          return response.status(409).json({ error: 'employeeCode is already assigned.' });
        }
        if (error.code === '23503' || error.code === '23514') {
          return response.status(400).json({
            error: 'The selected province and chiefdom assignment is invalid.',
          });
        }
        throw error;
      }
    },
  );

  router.delete(
    '/:profileId',
    requirePermission(resource, 'delete'),
    async (request, response) => {
      if (!uuidPattern.test(request.params.profileId)) {
        return response.status(400).json({ error: 'profileId must be a valid UUID.' });
      }
      const result = await request.app.locals.pool.query(
        `DELETE FROM ${table} WHERE id = $1 RETURNING id`,
        [request.params.profileId],
      );
      if (result.rowCount === 0) {
        return response.status(404).json({ error: 'Staff profile not found.' });
      }
      return response.status(204).end();
    },
  );

  return router;
}

export const agentManagementRouter = createStaffRouter({
  table: 'agent_profiles',
  resource: 'agents',
  role: 'agent',
});

export const fieldOfficerManagementRouter = createStaffRouter({
  table: 'field_officer_profiles',
  resource: 'field_officers',
  role: 'field_officer',
  includeSpecialization: true,
});
