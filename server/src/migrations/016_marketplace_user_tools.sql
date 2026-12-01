ALTER TABLE users
  ADD COLUMN profile_photo_secure_url TEXT,
  ADD COLUMN profile_photo_public_id VARCHAR(255);

CREATE TABLE marketplace_favorites (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE marketplace_cart_items (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity_kg NUMERIC(14, 3) NOT NULL CHECK (quantity_kg > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TRIGGER marketplace_cart_items_updated_at
  BEFORE UPDATE ON marketplace_cart_items
  FOR EACH ROW EXECUTE FUNCTION update_record_timestamp();

CREATE TABLE marketplace_user_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme VARCHAR(8) NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER marketplace_user_preferences_updated_at
  BEFORE UPDATE ON marketplace_user_preferences
  FOR EACH ROW EXECUTE FUNCTION update_record_timestamp();
