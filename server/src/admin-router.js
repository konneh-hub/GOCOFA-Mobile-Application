import { Router } from 'express';

import { requireAdmin, requireAuth } from './middleware/auth.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/users', async (request, response) => {
  const { role } = request.query;
  if (!['user', 'agent', 'field_officer'].includes(role)) {
    return response.status(400).json({
      error: 'role must be user, agent, or field_officer.',
    });
  }

  const result = await request.app.locals.pool.query(
    `SELECT users.id, users.full_name, users.email, users.phone,
            roles.name AS role_name
     FROM users
     JOIN roles ON roles.id = users.role_id
     WHERE roles.name = $1
     ORDER BY users.created_at DESC, users.full_name`,
    [role],
  );
  return response.json({
    users: result.rows.map((user) => ({
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      phone: user.phone,
      role: user.role_name,
    })),
  });
});

router.get('/permissions', async (request, response) => {
  const result = await request.app.locals.pool.query(
    `SELECT id, resource, action
     FROM permissions
     ORDER BY resource, action`,
  );
  return response.json({
    permissions: result.rows.map((permission) => ({
      id: permission.id,
      resource: permission.resource,
      action: permission.action,
      key: `${permission.resource}:${permission.action}`,
    })),
  });
});

router.get('/roles', async (request, response) => {
  const result = await request.app.locals.pool.query(
    `SELECT roles.id, roles.name, roles.description,
            COALESCE(
              array_agg(permissions.resource || ':' || permissions.action)
                FILTER (WHERE permissions.id IS NOT NULL),
              ARRAY[]::text[]
            ) AS permissions
     FROM roles
     LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
     LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
     GROUP BY roles.id, roles.name, roles.description
     ORDER BY roles.name`,
  );
  return response.json({ roles: result.rows });
});

router.put('/roles/:roleName/permissions', async (request, response) => {
  const { roleName } = request.params;
  const permissionKeys = request.body?.permissions;

  if (
    !Array.isArray(permissionKeys) ||
    permissionKeys.length > 100 ||
    permissionKeys.some((key) => typeof key !== 'string') ||
    new Set(permissionKeys).size !== permissionKeys.length
  ) {
    return response.status(400).json({
      error: 'permissions must be an array of up to 100 unique permission keys.',
    });
  }
  if (roleName === 'admin') {
    return response.status(400).json({ error: 'The admin role retains full access.' });
  }

  const client = await request.app.locals.pool.connect();
  try {
    await client.query('BEGIN');

    const roleResult = await client.query(
      'SELECT id, name FROM roles WHERE name = $1 FOR UPDATE',
      [roleName],
    );
    if (roleResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return response.status(404).json({ error: 'Role not found.' });
    }

    const permissionResult = await client.query(
      `SELECT id, resource || ':' || action AS key
       FROM permissions
       WHERE resource || ':' || action = ANY($1::text[])`,
      [permissionKeys],
    );
    if (permissionResult.rowCount !== permissionKeys.length) {
      await client.query('ROLLBACK');
      return response.status(400).json({ error: 'One or more permissions are unknown.' });
    }

    const roleId = roleResult.rows[0].id;
    await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
    if (permissionResult.rows.length > 0) {
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, permission_id
         FROM unnest($2::uuid[]) AS permission_id`,
        [roleId, permissionResult.rows.map((permission) => permission.id)],
      );
    }

    await client.query('COMMIT');
    return response.json({
      role: roleName,
      permissions: permissionResult.rows.map((permission) => permission.key).sort(),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

export default router;
