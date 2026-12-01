import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';

import { config } from './config.js';
import { requireAuth } from './middleware/auth.js';
import { parseLoginInput, parseSignupInput, ValidationError } from './validation.js';

const router = Router();
const passwordCost = 12;
const dummyPasswordHash = await bcrypt.hash(randomBytes(32).toString('hex'), passwordCost);

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again later.' },
});

function createToken(userId) {
  return jwt.sign({}, config.jwtSecret, {
    subject: userId,
    issuer: 'gocofa-api',
    audience: 'gocofa-app',
    expiresIn: '1h',
  });
}

function safeUser(row) {
  const user = {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (Array.isArray(row.permissions)) {
    user.permissions = row.permissions;
  }
  return user;
}

function validationResponse(error, response) {
  if (error instanceof ValidationError) {
    response.status(400).json({ error: error.message });
    return true;
  }
  return false;
}

router.post('/signup', authRateLimit, async (request, response) => {
  let input;
  try {
    input = parseSignupInput(request.body);
  } catch (error) {
    if (validationResponse(error, response)) return;
    throw error;
  }

  const passwordHash = await bcrypt.hash(input.password, passwordCost);
  let result;
  try {
    result = await request.app.locals.pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role_id)
       VALUES ($1, $2, $3, $4, (SELECT id FROM roles WHERE name = 'user'))
       RETURNING id, full_name, email, phone, created_at, updated_at,
                 'user'::text AS role_name`,
      [input.fullName, input.email, input.phone, passwordHash],
    );
  } catch (error) {
    if (error.code === '23505') {
      return response.status(409).json({
        error: 'An account may already use those details.',
      });
    }
    throw error;
  }

  const user = safeUser(result.rows[0]);
  return response.status(201).json({ token: createToken(user.id), user });
});

router.post('/login', authRateLimit, async (request, response) => {
  let input;
  try {
    input = parseLoginInput(request.body);
  } catch (error) {
    if (validationResponse(error, response)) return;
    throw error;
  }

  const contactColumn = input.email === null ? 'phone' : 'email';
  const contactValue = input.email ?? input.phone;
  const result = await request.app.locals.pool.query(
    `SELECT users.id, users.full_name, users.email, users.phone,
            users.created_at, users.updated_at,
            users.password_hash, roles.name AS role_name
     FROM users
     JOIN roles ON roles.id = users.role_id
     WHERE users.${contactColumn} = $1`,
    [contactValue],
  );
  const row = result.rows[0];
  const passwordMatches = await bcrypt.compare(
    input.password,
    row?.password_hash ?? dummyPasswordHash,
  );

  if (!row || !passwordMatches) {
    return response.status(401).json({ error: 'Invalid email/phone number or password.' });
  }

  const user = safeUser(row);
  return response.json({ token: createToken(user.id), user });
});

router.get('/me', requireAuth, async (request, response) => {
  const result = await request.app.locals.pool.query(
    `SELECT users.id, users.full_name, users.email, users.phone,
            users.created_at, users.updated_at,
            roles.name AS role_name,
            COALESCE(
              array_agg(DISTINCT permissions.resource || ':' || permissions.action)
                FILTER (WHERE permissions.id IS NOT NULL),
              ARRAY[]::text[]
            ) AS permissions
     FROM users
     JOIN roles ON roles.id = users.role_id
     LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
     LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
     WHERE users.id = $1
     GROUP BY users.id, users.full_name, users.email, users.phone,
              users.created_at, users.updated_at, roles.name`,
    [request.auth.userId],
  );
  if (!result.rows[0]) {
    return response.status(401).json({ error: 'Authentication required.' });
  }
  return response.json({ user: safeUser(result.rows[0]) });
});

export default router;
