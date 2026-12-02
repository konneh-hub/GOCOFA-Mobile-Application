CREATE TABLE agent_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  employee_code VARCHAR(40) NOT NULL UNIQUE,
  province_id SMALLINT REFERENCES provinces(id) ON DELETE RESTRICT,
  chiefdom_id SMALLINT,
  assigned_area VARCHAR(160),
  status VARCHAR(12) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  notes VARCHAR(1000),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT agent_profile_area_pair CHECK (
    (province_id IS NULL AND chiefdom_id IS NULL)
    OR (province_id IS NOT NULL AND chiefdom_id IS NOT NULL)
  ),
  CONSTRAINT agent_profile_chiefdom_matches_province
    FOREIGN KEY (chiefdom_id, province_id)
    REFERENCES chiefdoms(id, province_id)
    ON DELETE RESTRICT
);

CREATE TABLE field_officer_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  employee_code VARCHAR(40) NOT NULL UNIQUE,
  province_id SMALLINT REFERENCES provinces(id) ON DELETE RESTRICT,
  chiefdom_id SMALLINT,
  assigned_area VARCHAR(160),
  specialization VARCHAR(120),
  status VARCHAR(12) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  notes VARCHAR(1000),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT field_officer_profile_area_pair CHECK (
    (province_id IS NULL AND chiefdom_id IS NULL)
    OR (province_id IS NOT NULL AND chiefdom_id IS NOT NULL)
  ),
  CONSTRAINT field_officer_profile_chiefdom_matches_province
    FOREIGN KEY (chiefdom_id, province_id)
    REFERENCES chiefdoms(id, province_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER agent_profiles_updated_at
  BEFORE UPDATE ON agent_profiles
  FOR EACH ROW EXECUTE FUNCTION update_record_timestamp();

CREATE TRIGGER field_officer_profiles_updated_at
  BEFORE UPDATE ON field_officer_profiles
  FOR EACH ROW EXECUTE FUNCTION update_record_timestamp();

CREATE INDEX agent_profiles_province_status_idx
  ON agent_profiles (province_id, status);
CREATE INDEX field_officer_profiles_province_status_idx
  ON field_officer_profiles (province_id, status);
