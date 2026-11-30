ALTER TABLE farmers
  ADD COLUMN verification_status VARCHAR(12) NOT NULL DEFAULT 'pending',
  ADD COLUMN rejection_reason VARCHAR(1000),
  ADD COLUMN reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reviewed_at TIMESTAMPTZ,
  ADD CONSTRAINT farmers_verification_status_check
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  ADD CONSTRAINT farmers_rejection_reason_check
    CHECK (
      (verification_status = 'rejected' AND rejection_reason IS NOT NULL AND BTRIM(rejection_reason) <> '')
      OR (verification_status <> 'rejected' AND rejection_reason IS NULL)
    );

CREATE INDEX farmers_verification_status_created_at_idx
  ON farmers (verification_status, created_at DESC);
