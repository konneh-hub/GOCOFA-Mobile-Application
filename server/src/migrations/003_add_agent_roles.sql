INSERT INTO roles (name, description)
VALUES
  ('agent', 'Gocofa agent'),
  ('field_officer', 'Gocofa field officer')
ON CONFLICT (name) DO NOTHING;
