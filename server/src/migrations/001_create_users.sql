CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(254) UNIQUE,
  phone VARCHAR(12) UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_one_contact_method CHECK ((email IS NOT NULL) <> (phone IS NOT NULL)),
  CONSTRAINT users_email_normalized CHECK (email IS NULL OR email = LOWER(email)),
  CONSTRAINT users_phone_format CHECK (phone IS NULL OR phone ~ '^\+232[0-9]{8}$')
);
