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
