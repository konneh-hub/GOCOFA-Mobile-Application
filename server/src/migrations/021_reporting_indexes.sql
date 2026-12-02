-- Indexes supporting date-filtered business reports and staff performance aggregates.
CREATE INDEX IF NOT EXISTS cocoa_purchases_agent_created_at_idx
  ON cocoa_purchases (purchased_by, created_at DESC)
  WHERE purchased_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS farmers_registrar_created_at_idx
  ON farmers (registered_by, created_at DESC)
  WHERE registered_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS farms_registrar_created_at_idx
  ON farms (registered_by, created_at DESC)
  WHERE registered_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS marketplace_orders_created_at_idx
  ON marketplace_order_requests (created_at DESC);

CREATE INDEX IF NOT EXISTS agent_profiles_created_at_idx
  ON agent_profiles (created_at DESC);

CREATE INDEX IF NOT EXISTS field_officer_profiles_created_at_idx
  ON field_officer_profiles (created_at DESC);
