ALTER TABLE users
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE roles
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE permissions
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE role_permissions
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE provinces
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE chiefdoms
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE farmers
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE farm_photos
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE OR REPLACE FUNCTION update_record_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'roles', 'permissions', 'role_permissions', 'provinces',
    'chiefdoms', 'farmers', 'farms', 'farm_photos'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION update_record_timestamp()',
      table_name || '_updated_at',
      table_name
    );
  END LOOP;
END;
$$;

CREATE SEQUENCE cocoa_purchases_transaction_seq;

ALTER TABLE farms
  ADD CONSTRAINT farms_id_farmer_id_unique UNIQUE (id, farmer_id);

CREATE TABLE cocoa_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id VARCHAR(32) NOT NULL UNIQUE
    DEFAULT ('COCOA-' || LPAD(nextval('cocoa_purchases_transaction_seq')::TEXT, 8, '0')),
  farmer_id UUID NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  farm_id UUID,
  cost_per_kg NUMERIC(12, 2) NOT NULL CHECK (cost_per_kg > 0),
  quantity_kg NUMERIC(14, 3) NOT NULL CHECK (quantity_kg > 0),
  total_cost NUMERIC(24, 2)
    GENERATED ALWAYS AS (ROUND(cost_per_kg * quantity_kg, 2)) STORED,
  latitude NUMERIC(10, 7) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(10, 7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_captured_at TIMESTAMPTZ NOT NULL,
  verification_status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  rejection_reason VARCHAR(1000),
  purchased_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cocoa_purchases_farm_belongs_to_farmer
    FOREIGN KEY (farm_id, farmer_id)
    REFERENCES farms(id, farmer_id)
    ON DELETE RESTRICT,
  CONSTRAINT cocoa_purchases_rejection_reason_check CHECK (
    (verification_status = 'rejected' AND rejection_reason IS NOT NULL AND BTRIM(rejection_reason) <> '')
    OR (verification_status <> 'rejected' AND rejection_reason IS NULL)
  )
);

CREATE TABLE cocoa_purchase_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES cocoa_purchases(id) ON DELETE CASCADE,
  secure_url TEXT NOT NULL,
  public_id VARCHAR(255) NOT NULL,
  position SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (purchase_id, public_id),
  UNIQUE (purchase_id, position)
);

CREATE TABLE inventory_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL UNIQUE REFERENCES cocoa_purchases(id) ON DELETE RESTRICT,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'cocoa_purchases', 'cocoa_purchase_photos', 'inventory_receipts'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION update_record_timestamp()',
      table_name || '_updated_at',
      table_name
    );
  END LOOP;
END;
$$;

CREATE INDEX cocoa_purchases_farmer_id_idx ON cocoa_purchases (farmer_id);
CREATE INDEX cocoa_purchases_farm_id_idx ON cocoa_purchases (farm_id);
CREATE INDEX cocoa_purchases_status_created_at_idx
  ON cocoa_purchases (verification_status, created_at DESC);
CREATE INDEX cocoa_purchase_photos_purchase_id_idx ON cocoa_purchase_photos (purchase_id);
CREATE INDEX inventory_receipts_received_at_idx ON inventory_receipts (received_at DESC);
