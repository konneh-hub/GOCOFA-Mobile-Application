CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_type_not_empty CHECK (LENGTH(BTRIM(type)) > 0),
  CONSTRAINT notifications_title_not_empty CHECK (LENGTH(BTRIM(title)) > 0),
  CONSTRAINT notifications_message_not_empty CHECK (LENGTH(BTRIM(message)) > 0),
  CONSTRAINT notifications_data_object CHECK (jsonb_typeof(data) = 'object')
);

CREATE TABLE notification_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL
    REFERENCES notifications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_recipient_unique UNIQUE (notification_id, user_id)
);

CREATE INDEX notification_recipients_inbox_idx
  ON notification_recipients (user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX notification_recipients_unread_idx
  ON notification_recipients (user_id)
  WHERE read_at IS NULL AND deleted_at IS NULL;

CREATE INDEX notifications_created_at_idx
  ON notifications (created_at DESC);


CREATE FUNCTION create_module_submission_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  record_json JSONB := to_jsonb(NEW);
  module_resource TEXT;
  notification_type TEXT;
  notification_title TEXT;
  notification_message TEXT;
  notification_data JSONB;
  notification_actor UUID;
  notification_id UUID;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'farmers' THEN
      module_resource := 'module_farmer_management';
      notification_type := 'farmer.submitted';
      notification_title := 'New farmer registration';
      notification_message := 'A farmer registration is awaiting review.';
      notification_actor := NULLIF(record_json ->> 'registered_by', '')::UUID;
    WHEN 'farms' THEN
      module_resource := 'module_farm_gps_mapping';
      notification_type := 'farm.submitted';
      notification_title := 'New farm GPS registration';
      notification_message := 'A farm GPS record has been submitted.';
      notification_actor := NULLIF(record_json ->> 'registered_by', '')::UUID;
    WHEN 'cocoa_purchases' THEN
      module_resource := 'module_cocoa_purchasing';
      notification_type := 'cocoa_purchase.submitted';
      notification_title := 'New cocoa purchase';
      notification_message := 'A cocoa purchase is awaiting verification.';
      notification_actor := NULLIF(record_json ->> 'purchased_by', '')::UUID;
    WHEN 'products' THEN
      module_resource := 'module_product_management';
      notification_type := 'product.submitted';
      notification_title := 'New Marketplace product';
      notification_message := 'A product has been submitted for verification.';
      notification_actor := NULLIF(record_json ->> 'submitted_by', '')::UUID;
    ELSE
      RETURN NEW;
  END CASE;

  notification_data := jsonb_build_object(
    'module', TG_TABLE_NAME,
    'recordId', NEW.id
  );

  INSERT INTO notifications (
    type,
    title,
    message,
    data,
    created_by
  )
  VALUES (
    notification_type,
    notification_title,
    notification_message,
    notification_data,
    notification_actor
  )
  RETURNING id INTO notification_id;

  INSERT INTO notification_recipients (notification_id, user_id)
  SELECT notification_id, users.id
  FROM users
  JOIN roles ON roles.id = users.role_id
  LEFT JOIN role_permissions ON role_permissions.role_id = roles.id
  LEFT JOIN permissions ON permissions.id = role_permissions.permission_id
  WHERE roles.name = 'admin'
     OR (
       permissions.resource = module_resource
       AND permissions.action = 'read'
     )
  ON CONFLICT (notification_id, user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE FUNCTION create_module_review_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  record_json JSONB := to_jsonb(NEW);
  module_name TEXT;
  owner_id UUID;
  actor_id UUID;
  notification_id UUID;
  notification_status TEXT := NEW.verification_status;
  notification_title TEXT;
  notification_message TEXT;
BEGIN
  IF OLD.verification_status IS NOT DISTINCT FROM NEW.verification_status THEN
    RETURN NEW;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'farmers' THEN
      module_name := 'farmer';
      owner_id := NULLIF(record_json ->> 'registered_by', '')::UUID;
    WHEN 'farms' THEN
      module_name := 'farm';
      owner_id := NULLIF(record_json ->> 'registered_by', '')::UUID;
    WHEN 'cocoa_purchases' THEN
      module_name := 'cocoa_purchase';
      owner_id := NULLIF(record_json ->> 'purchased_by', '')::UUID;
    WHEN 'products' THEN
      module_name := 'product';
      owner_id := NULLIF(record_json ->> 'submitted_by', '')::UUID;
    ELSE
      RETURN NEW;
  END CASE;

  actor_id := NULLIF(record_json ->> 'reviewed_by', '')::UUID;
  notification_title := CASE
    WHEN notification_status IN ('verified', 'approved')
      THEN 'Your ' || REPLACE(module_name, '_', ' ') || ' was approved'
    ELSE 'Your ' || REPLACE(module_name, '_', ' ') || ' was rejected'
  END;
  notification_message := CASE
    WHEN notification_status IN ('verified', 'approved')
      THEN 'The submitted record has been approved.'
    ELSE
      'The submitted record was rejected. ' ||
      COALESCE(NULLIF(record_json ->> 'rejection_reason', ''), '')
  END;

  INSERT INTO notifications (
    type,
    title,
    message,
    data,
    created_by
  )
  VALUES (
    module_name || '.reviewed',
    notification_title,
    notification_message,
    jsonb_build_object(
      'module', TG_TABLE_NAME,
      'recordId', NEW.id,
      'status', notification_status,
      'rejectionReason', record_json ->> 'rejection_reason'
    ),
    actor_id
  )
  RETURNING id INTO notification_id;

  IF owner_id IS NOT NULL THEN
    INSERT INTO notification_recipients (notification_id, user_id)
    VALUES (notification_id, owner_id)
    ON CONFLICT (notification_id, user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER farmers_submission_notification
  AFTER INSERT ON farmers
  FOR EACH ROW EXECUTE FUNCTION create_module_submission_notification();

CREATE TRIGGER farms_submission_notification
  AFTER INSERT ON farms
  FOR EACH ROW EXECUTE FUNCTION create_module_submission_notification();

CREATE TRIGGER cocoa_purchases_submission_notification
  AFTER INSERT ON cocoa_purchases
  FOR EACH ROW EXECUTE FUNCTION create_module_submission_notification();

CREATE TRIGGER products_submission_notification
  AFTER INSERT ON products
  FOR EACH ROW EXECUTE FUNCTION create_module_submission_notification();

CREATE TRIGGER farmers_review_notification
  AFTER UPDATE OF verification_status ON farmers
  FOR EACH ROW EXECUTE FUNCTION create_module_review_notification();

CREATE TRIGGER farms_review_notification
  AFTER UPDATE OF verification_status ON farms
  FOR EACH ROW EXECUTE FUNCTION create_module_review_notification();

CREATE TRIGGER cocoa_purchases_review_notification
  AFTER UPDATE OF verification_status ON cocoa_purchases
  FOR EACH ROW EXECUTE FUNCTION create_module_review_notification();

CREATE TRIGGER products_review_notification
  AFTER UPDATE OF verification_status ON products
  FOR EACH ROW EXECUTE FUNCTION create_module_review_notification();
