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
