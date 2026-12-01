ALTER TABLE marketplace_order_requests
  ADD COLUMN customer_read_at TIMESTAMPTZ;

CREATE INDEX marketplace_order_requests_customer_unread_idx
  ON marketplace_order_requests (buyer_id)
  WHERE status IN ('confirmed', 'rejected') AND customer_read_at IS NULL;
