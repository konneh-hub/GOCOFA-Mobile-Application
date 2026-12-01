ALTER TABLE farmers
  ADD COLUMN district VARCHAR(100);

CREATE SEQUENCE products_product_code_seq;

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_code VARCHAR(40) NOT NULL UNIQUE
    DEFAULT ('GOCOFA-PROD-' || LPAD(nextval('products_product_code_seq')::TEXT, 8, '0')),
  name VARCHAR(120) NOT NULL,
  photo_secure_url TEXT NOT NULL,
  photo_public_id VARCHAR(255) NOT NULL,
  source_receipt_id UUID REFERENCES inventory_receipts(id) ON DELETE RESTRICT,
  origin_district VARCHAR(100),
  origin_chiefdom VARCHAR(120),
  origin_community VARCHAR(160),
  quantity_kg NUMERIC(14, 3) NOT NULL CHECK (quantity_kg > 0),
  price_per_kg NUMERIC(12, 2) NOT NULL CHECK (price_per_kg > 0),
  available BOOLEAN NOT NULL DEFAULT TRUE,
  verification_status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  rejection_reason VARCHAR(1000),
  submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT products_origin_check CHECK (
    (source_receipt_id IS NULL AND origin_chiefdom IS NULL AND origin_community IS NULL)
    OR (source_receipt_id IS NOT NULL AND origin_chiefdom IS NOT NULL AND origin_community IS NOT NULL)
  ),
  CONSTRAINT products_rejection_reason_check CHECK (
    (verification_status = 'rejected' AND rejection_reason IS NOT NULL AND BTRIM(rejection_reason) <> '')
    OR (verification_status <> 'rejected' AND rejection_reason IS NULL)
  )
);

CREATE TRIGGER products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_record_timestamp();

CREATE INDEX products_status_created_at_idx
  ON products (verification_status, created_at DESC);
CREATE INDEX products_source_receipt_id_idx
  ON products (source_receipt_id)
  WHERE source_receipt_id IS NOT NULL;
CREATE INDEX products_public_catalogue_idx
  ON products (created_at DESC)
  WHERE verification_status = 'verified' AND available = TRUE;
