const sensitiveKeyPattern = /(password|token|secret|authorization|cookie|credential|api.?key|refresh.?token)/i;

function sanitizeValue(value, depth = 0) {
  if (depth > 6) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizeValue(item, depth + 1));
  }
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 100)
      .map(([key, item]) => [
        key,
        sensitiveKeyPattern.test(key)
          ? '[REDACTED]'
          : sanitizeValue(item, depth + 1),
      ]),
  );
}

function toJsonObject(value) {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Audit snapshots must be JSON objects.');
  }
  const sanitized = sanitizeValue(value);
  if (JSON.stringify(sanitized).length > 20000) {
    throw new RangeError('Audit snapshots cannot exceed 20000 characters.');
  }
  return sanitized;
}

export async function writeAuditLog(client, input) {
  if (!client || typeof client.query !== 'function') {
    throw new TypeError('A database client is required to write an audit log.');
  }

  const {
    actorId = null,
    actorRole = null,
    action,
    resource,
    resourceId = null,
    summary,
    beforeData = null,
    afterData = null,
    metadata = {},
    ipAddress = null,
    userAgent = null,
    requestId = null,
  } = input ?? {};

  if (typeof action !== 'string' || !/^[a-z][a-z0-9_.-]{1,79}$/.test(action)) {
    throw new TypeError('A valid audit action is required.');
  }
  if (typeof resource !== 'string' || !/^[a-z][a-z0-9_.-]{1,79}$/.test(resource)) {
    throw new TypeError('A valid audit resource is required.');
  }
  if (typeof summary !== 'string' || summary.trim().length < 1 || summary.trim().length > 500) {
    throw new TypeError('Audit summary must contain 1 to 500 characters.');
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new TypeError('Audit metadata must be a JSON object.');
  }

  const safeMetadata = toJsonObject(metadata);
  if (JSON.stringify(safeMetadata).length > 8000) {
    throw new RangeError('Audit metadata cannot exceed 8000 characters.');
  }

  const result = await client.query(
    `INSERT INTO audit_logs (
       actor_id, actor_role, action, resource, resource_id, summary,
       before_data, after_data, metadata, ip_address, user_agent, request_id
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb,
       $10, $11, $12
     )
     RETURNING id, created_at`,
    [
      actorId,
      actorRole,
      action,
      resource,
      resourceId === null ? null : String(resourceId),
      summary.trim(),
      beforeData === null ? null : JSON.stringify(toJsonObject(beforeData)),
      afterData === null ? null : JSON.stringify(toJsonObject(afterData)),
      JSON.stringify(safeMetadata),
      ipAddress,
      typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
      typeof requestId === 'string' ? requestId.slice(0, 100) : null,
    ],
  );

  return result.rows[0];
}
