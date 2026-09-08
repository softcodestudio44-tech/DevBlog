-- ============================================================
-- 0008: Fix real-time for chat and notifications
-- Supabase Realtime requires REPLICA IDENTITY FULL on tables
-- that use postgres_changes, otherwise INSERT/UPDATE/DELETE
-- events silently never fire.
-- Run via: supabase db query --linked -f supabase/migrations/0008_realtime_replica_identity.sql
-- ============================================================

-- ------------------------------------------------------------
-- 1) REPLICA IDENTITY FULL for all realtime tables
--    Required so UPDATE/DELETE events include full row data
-- ------------------------------------------------------------
ALTER TABLE public.messages REPLICA IDENTITY FULL;
ALTER TABLE public.direct_messages REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.posts REPLICA IDENTITY FULL;
ALTER TABLE public.comments REPLICA IDENTITY FULL;
ALTER TABLE public.likes REPLICA IDENTITY FULL;
ALTER TABLE public.follows REPLICA IDENTITY FULL;
ALTER TABLE public.betty_ai_messages REPLICA IDENTITY FULL;
ALTER TABLE public.profiles REPLICA IDENTITY FULL;

-- ------------------------------------------------------------
-- 2) Add remaining tables to the realtime publication
-- ------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'betty_ai_messages',
    'polls',
    'poll_votes',
    'post_welcomes',
    'profiles'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 3) Notification trigger: send a notification when a channel
--    message is created (group chat notifications)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_channel_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _channel_name text;
BEGIN
  SELECT name INTO _channel_name FROM public.channels WHERE id = NEW.channel_id;

  INSERT INTO public.notifications (user_id, type, message, source_id, source_type, actor_id)
  SELECT DISTINCT
    m.author_id AS user_id,
    'channel' AS type,
    'Someone posted in #' || _channel_name,
    m.author_id::text AS source_id,
    'channel' AS source_type,
    NEW.author_id AS actor_id
  FROM public.messages m
  WHERE m.channel_id = NEW.channel_id
    AND m.author_id <> NEW.author_id;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notify_channel_message_trigger ON public.messages;
CREATE TRIGGER notify_channel_message_trigger
  AFTER INSERT ON public.messages
  FOR EACH ROW
  WHEN (NEW.author_id IS NOT NULL)
  EXECUTE FUNCTION public.notify_channel_message();

-- ------------------------------------------------------------
-- 4) Trigger notification on comment reply (mentions)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_comment_reply()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, type, message, source_id, source_type, actor_id)
    SELECT
      c.author_id,
      'reply',
      'replied to your comment',
      NEW.post_id::text,
      'post',
      NEW.author_id
    FROM public.comments c
    WHERE c.id = NEW.parent_id
      AND c.author_id <> NEW.author_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_comment_reply_trigger ON public.comments;
CREATE TRIGGER notify_comment_reply_trigger
  AFTER INSERT ON public.comments
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_comment_reply();

-- ------------------------------------------------------------
-- DONE
-- ------------------------------------------------------------
SELECT 'Realtime fixed: REPLICA IDENTITY FULL set, missing tables published, channel/reply notifications added.' AS status;
