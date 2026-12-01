CREATE SEQUENCE marketplace_order_number_seq;

CREATE TABLE marketplace_order_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(40) NOT NULL UNIQUE
    DEFAULT ('GOCOFA-ORD-' || LPAD(nextval('marketplace_order_number_seq')::TEXT, 8, '0')),
  buyer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_code VARCHAR(40) NOT NULL,
  product_name VARCHAR(120) NOT NULL,
  quantity_kg NUMERIC(14, 3) NOT NULL CHECK (quantity_kg > 0),
  price_per_kg NUMERIC(12, 2) NOT NULL CHECK (price_per_kg > 0),
  total_cost NUMERIC(14, 2) NOT NULL CHECK (total_cost > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER marketplace_order_requests_updated_at
  BEFORE UPDATE ON marketplace_order_requests
  FOR EACH ROW EXECUTE FUNCTION update_record_timestamp();

CREATE INDEX marketplace_order_requests_buyer_created_at_idx
  ON marketplace_order_requests (buyer_id, created_at DESC);
