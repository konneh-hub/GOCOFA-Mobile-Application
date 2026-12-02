ALTER TABLE marketplace_order_requests
  DROP CONSTRAINT marketplace_order_requests_status_check,
  ADD CONSTRAINT marketplace_order_requests_status_check
    CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled', 'fulfilled')),
  DROP CONSTRAINT marketplace_order_reviewed_at_check,
  ADD CONSTRAINT marketplace_order_reviewed_at_check CHECK (
    (status IN ('pending', 'cancelled') AND reviewed_at IS NULL)
    OR (status IN ('confirmed', 'rejected', 'fulfilled') AND reviewed_at IS NOT NULL)
  ),
  ADD COLUMN cancelled_at TIMESTAMPTZ,
  ADD COLUMN fulfilled_at TIMESTAMPTZ,
  ADD COLUMN fulfilled_by UUID REFERENCES users(id) ON DELETE SET NULL;

UPDATE marketplace_order_requests
SET cancelled_at = COALESCE(updated_at, created_at)
WHERE status = 'cancelled';

ALTER TABLE marketplace_order_requests
  ADD CONSTRAINT marketplace_order_cancelled_at_check CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL)
    OR (status <> 'cancelled' AND cancelled_at IS NULL)
  ),
  ADD CONSTRAINT marketplace_order_fulfilled_at_check CHECK (
    (status = 'fulfilled' AND fulfilled_at IS NOT NULL)
    OR (status <> 'fulfilled' AND fulfilled_at IS NULL AND fulfilled_by IS NULL)
  );

DROP INDEX marketplace_order_requests_customer_unread_idx;

CREATE INDEX marketplace_order_requests_customer_unread_idx
  ON marketplace_order_requests (buyer_id)
  WHERE status IN ('confirmed', 'rejected', 'fulfilled')
    AND customer_read_at IS NULL;