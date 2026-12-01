CREATE SEQUENCE farms_farm_code_seq;

CREATE TABLE farms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_code VARCHAR(32) NOT NULL UNIQUE
    DEFAULT ('FARM-' || nextval('farms_farm_code_seq')::TEXT),
  farmer_id UUID NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  boundary JSONB NOT NULL,
  area_hectares NUMERIC(14, 6) NOT NULL CHECK (area_hectares > 0),
  verification_status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  rejection_reason VARCHAR(1000),
  registered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT farms_boundary_shape CHECK (
    CASE
      WHEN jsonb_typeof(boundary) = 'array'
        THEN jsonb_array_length(boundary) BETWEEN 3 AND 200
      ELSE FALSE
    END
  ),
  CONSTRAINT farms_rejection_reason_check CHECK (
    (verification_status = 'rejected' AND rejection_reason IS NOT NULL AND BTRIM(rejection_reason) <> '')
    OR (verification_status <> 'rejected' AND rejection_reason IS NULL)
  )
);

CREATE TABLE farm_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  secure_url TEXT NOT NULL,
  public_id VARCHAR(255) NOT NULL,
  position SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (farm_id, public_id),
  UNIQUE (farm_id, position)
);

CREATE INDEX farms_farmer_id_idx ON farms (farmer_id);
CREATE INDEX farms_created_at_idx ON farms (created_at DESC);
CREATE INDEX farms_verification_status_idx ON farms (verification_status);
