ALTER TABLE products
  ADD COLUMN fulfilled_quantity_kg NUMERIC(14, 3) NOT NULL DEFAULT 0
    CHECK (fulfilled_quantity_kg >= 0 AND fulfilled_quantity_kg <= quantity_kg);

ALTER TABLE marketplace_order_requests
  ADD COLUMN reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reviewed_at TIMESTAMPTZ,
  ADD COLUMN rejection_reason VARCHAR(1000),
  ADD CONSTRAINT marketplace_order_reviewed_at_check CHECK (
    (status IN ('pending', 'cancelled') AND reviewed_at IS NULL)
    OR (status IN ('confirmed', 'rejected') AND reviewed_at IS NOT NULL)
  ),
  ADD CONSTRAINT marketplace_order_rejection_reason_check CHECK (
    (status = 'rejected' AND rejection_reason IS NOT NULL AND BTRIM(rejection_reason) <> '')
    OR (status <> 'rejected' AND rejection_reason IS NULL)
  );

CREATE INDEX marketplace_order_requests_status_created_at_idx
  ON marketplace_order_requests (status, created_at DESC);
