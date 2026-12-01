ALTER TABLE farms
  ADD COLUMN latitude NUMERIC(10, 7),
  ADD COLUMN longitude NUMERIC(10, 7);

UPDATE farms
SET latitude = (boundary -> 0 ->> 'latitude')::NUMERIC,
    longitude = (boundary -> 0 ->> 'longitude')::NUMERIC;

ALTER TABLE farms
  ALTER COLUMN latitude SET NOT NULL,
  ALTER COLUMN longitude SET NOT NULL,
  ADD CONSTRAINT farms_location_range CHECK (
    latitude BETWEEN -90 AND 90
    AND longitude BETWEEN -180 AND 180
  );
