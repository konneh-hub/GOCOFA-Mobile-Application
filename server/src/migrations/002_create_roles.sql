CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(50) NOT NULL UNIQUE,
  description VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO roles (name, description)
VALUES
  ('user', 'Standard Gocofa account'),
  ('admin', 'Gocofa administrator')
ON CONFLICT (name) DO NOTHING;

ALTER TABLE users
  ADD COLUMN role_id UUID REFERENCES roles(id) ON DELETE RESTRICT;

UPDATE users
SET role_id = (SELECT id FROM roles WHERE name = 'user')
WHERE role_id IS NULL;

ALTER TABLE users
  ALTER COLUMN role_id SET NOT NULL;

CREATE INDEX users_role_id_idx ON users(role_id);
