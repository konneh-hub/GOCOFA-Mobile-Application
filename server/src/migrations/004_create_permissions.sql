CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource VARCHAR(50) NOT NULL,
  action VARCHAR(10) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT permissions_resource_format CHECK (resource ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT permissions_action_check CHECK (action IN ('create', 'read', 'update', 'delete')),
  CONSTRAINT permissions_resource_action_unique UNIQUE (resource, action)
);

CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id)
);

INSERT INTO permissions (resource, action)
SELECT resources.resource, actions.action
FROM unnest(ARRAY['users', 'agents', 'field_officers']::VARCHAR[]) AS resources(resource)
CROSS JOIN unnest(ARRAY['create', 'read', 'update', 'delete']::VARCHAR[]) AS actions(action)
ON CONFLICT (resource, action) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.name = 'admin'
ON CONFLICT (role_id, permission_id) DO NOTHING;
