ALTER TABLE cocoa_purchases
  ALTER COLUMN latitude DROP NOT NULL,
  ALTER COLUMN longitude DROP NOT NULL,
  ALTER COLUMN location_captured_at DROP NOT NULL,
  ADD CONSTRAINT cocoa_purchases_location_fields_check CHECK (
    (latitude IS NULL AND longitude IS NULL AND location_captured_at IS NULL)
    OR
    (latitude IS NOT NULL AND longitude IS NOT NULL AND location_captured_at IS NOT NULL)
  );
