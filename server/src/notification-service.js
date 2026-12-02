const notificationTypePattern = /^[a-z][a-z0-9_.-]{1,59}$/;

export async function createNotification(client, input) {
  const {
    type,
    title,
    message,
    data = {},
    createdBy = null,
    recipientUserId = null,
    recipientRole = null,
    permission = null,
  } = input;

  if (!notificationTypePattern.test(type)) {
    throw new TypeError('Notification type must be a valid lowercase identifier.');
  }
  if (typeof title !== 'string' || title.trim().length === 0 || title.length > 160) {
    throw new TypeError('Notification title must contain 1 to 160 characters.');
  }
  if (typeof message !== 'string' || message.trim().length === 0 || message.length > 1000) {
    throw new TypeError('Notification message must contain 1 to 1000 characters.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('Notification data must be a JSON object.');
  }

  const targetCount = Number(Boolean(recipientUserId)) +
    Number(Boolean(recipientRole)) +
    Number(Boolean(permission));
  if (targetCount !== 1) {
    throw new TypeError('Exactly one notification recipient target is required.');
  }

  const inserted = await client.query(
    `INSERT INTO notifications (type, title, message, data, created_by)
     VALUES ($1, $2, $3, $4::jsonb, $5)
     RETURNING id`,
    [type, title.trim(), message.trim(), JSON.stringify(data), createdBy],
  );
  const notificationId = inserted.rows[0].id;

  let recipients;
  if (recipientUserId) {
    recipients = await client.query(
      'SELECT id FROM users WHERE id = $1',
      [recipientUserId],
    );
  } else if (recipientRole) {
    recipients = await client.query(
      `SELECT users.id
       FROM users
       JOIN roles ON roles.id = users.role_id
       WHERE roles.name = $1`,
      [recipientRole],
    );
  } else {
    recipients = await client.query(
      `SELECT DISTINCT users.id
       FROM users
       JOIN roles ON roles.id = users.role_id
       LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
       LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
       WHERE roles.name = 'admin'
          OR (
            permissions.resource = $1
            AND permissions.action = $2
          )`,
      [permission.resource, permission.action],
    );
  }

  if (recipientUserId && recipients.rowCount === 0) {
    const error = new Error('The selected notification recipient does not exist.');
    error.code = 'RECIPIENT_NOT_FOUND';
    throw error;
  }
  if (recipientRole && recipients.rowCount === 0) {
    const error = new Error('No users are currently assigned to the selected role.');
    error.code = 'ROLE_RECIPIENTS_NOT_FOUND';
    throw error;
  }

  if (recipients.rowCount > 0) {
    await client.query(
      `INSERT INTO notification_recipients (notification_id, user_id)
       SELECT $1, recipient_id
       FROM unnest($2::uuid[]) AS recipient_id
       ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [notificationId, recipients.rows.map((recipient) => recipient.id)],
    );
  }

  return {
    id: notificationId,
    recipientCount: recipients.rowCount,
  };
}
