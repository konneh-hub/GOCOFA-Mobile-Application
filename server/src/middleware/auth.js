import jwt from 'jsonwebtoken';

import { config } from '../config.js';

export function requireAuth(request, response, next) {
  const authorization = request.get('authorization') ?? '';
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return response.status(401).json({ error: 'Authentication required.' });
  }

  try {
    const payload = jwt.verify(token, config.jwtSecret, {
      issuer: 'gocofa-api',
      audience: 'gocofa-app',
    });
    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      return response.status(401).json({ error: 'Authentication required.' });
    }
    request.auth = { userId: payload.sub };
    return next();
  } catch {
    return response.status(401).json({ error: 'Authentication required.' });
  }
}

export async function requireAdmin(request, response, next) {
  const result = await request.app.locals.pool.query(
    `SELECT 1
     FROM users
     JOIN roles ON roles.id = users.role_id
     WHERE users.id = $1 AND roles.name = 'admin'`,
    [request.auth.userId],
  );
  if (result.rowCount === 0) {
    return response.status(403).json({ error: 'Administrator access required.' });
  }
  return next();
}

export function requireRole(roleName) {
  return async (request, response, next) => {
    const result = await request.app.locals.pool.query(
      `SELECT 1
       FROM users
       JOIN roles ON roles.id = users.role_id
       WHERE users.id = $1 AND roles.name = $2`,
      [request.auth.userId, roleName],
    );
    if (result.rowCount === 0) {
      return response.status(403).json({ error: 'Permission denied.' });
    }
    return next();
  };
}

export function requirePermission(resource, action) {
  return async (request, response, next) => {
    const result = await request.app.locals.pool.query(
      `SELECT 1
       FROM users
       JOIN roles ON roles.id = users.role_id
       LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
       LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
       WHERE users.id = $1
         AND roles.name <> 'user'
         AND (
           roles.name = 'admin'
           OR (permissions.resource = $2 AND permissions.action = $3)
         )
       LIMIT 1`,
      [request.auth.userId, resource, action],
    );
    if (result.rowCount === 0) {
      return response.status(403).json({ error: 'Permission denied.' });
    }
    return next();
  };
}

export function requireAnyPermission(resource, actions) {
  const acceptedActions = [...new Set(actions)];
  if (acceptedActions.length === 0) {
    throw new Error('At least one permission action is required.');
  }

  return async (request, response, next) => {
    const result = await request.app.locals.pool.query(
      `SELECT 1
       FROM users
       JOIN roles ON roles.id = users.role_id
       LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
       LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
       WHERE users.id = $1
         AND roles.name <> 'user'
         AND (
           roles.name = 'admin'
           OR (
             permissions.resource = $2
             AND permissions.action = ANY($3::VARCHAR[])
           )
         )
       LIMIT 1`,
      [request.auth.userId, resource, acceptedActions],
    );
    if (result.rowCount === 0) {
      return response.status(403).json({ error: 'Permission denied.' });
    }
    return next();
  };
}
