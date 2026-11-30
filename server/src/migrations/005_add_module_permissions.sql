INSERT INTO permissions (resource, action)
SELECT resources.resource, actions.action
FROM unnest(ARRAY[
  'dashboard',
  'module_user_management_roles',
  'module_farmer_management',
  'module_farm_gps_mapping',
  'module_field_officer_management',
  'module_buying_agent_management',
  'module_cocoa_purchasing',
  'module_inventory_management',
  'module_product_management',
  'module_market_place',
  'module_customer_management',
  'module_order_management',
  'module_report_analytics',
  'module_notifications_audit_logs'
]::VARCHAR[]) AS resources(resource)
CROSS JOIN unnest(ARRAY['create', 'read', 'update', 'delete']::VARCHAR[]) AS actions(action)
ON CONFLICT (resource, action) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.name = 'admin'
ON CONFLICT (role_id, permission_id) DO NOTHING;
