-- Tells listening API instances that a user has a new notification, so open browser tabs can refresh at once
-- instead of waiting for the next poll. NOTIFY is delivered only when the inserting transaction COMMITS, and is
-- dropped if it rolls back, so a client is never told about a notification it cannot yet read.
-- The payload is only the user id: no notification content ever travels through this channel.
CREATE FUNCTION notify_notification_created() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('trainflow_notifications', NEW.user_id::text);
  RETURN NEW;
END;
$$;

CREATE TRIGGER notifications_notify AFTER INSERT ON "notifications"
  FOR EACH ROW EXECUTE FUNCTION notify_notification_created();
