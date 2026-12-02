export async function recordAuditEvent(
  client,
  { actorUserId, action, entityType, entityId, details = {} },
) {
  await client.query(
    `INSERT INTO audit_logs (
       actor_user_id, action, entity_type, entity_id, details
     )
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actorUserId, action, entityType, entityId, JSON.stringify(details)],
  );
}

export async function createMarketplaceOrderNotification(client, orderId, eventType) {
  await client.query(
    `INSERT INTO marketplace_order_notifications (recipient_id, order_id, event_type)
     SELECT buyer_id, id, $2
     FROM marketplace_order_requests
     WHERE id = $1
     ON CONFLICT (order_id, event_type) DO NOTHING`,
    [orderId, eventType],
  );
}
