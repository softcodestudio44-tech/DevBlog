-- ============================================================
-- 0010: Fix notify_channel_message() trigger — missing RETURN
-- Trigger functions must return a value (NULL for AFTER triggers).
-- Without it, EVERY insert into public.messages failed with:
--   ERROR: control reached end of trigger procedure without RETURN
-- So nobody could send group chat messages.
-- Run via: supabase db query --linked -f supabase/migrations/0010_fix_notify_trigger_return.sql
-- ============================================================

CREATE OR REPLACE FUNCTION public.notify_channel_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;

SELECT 'notify_channel_message() fixed with RETURN NULL.' AS status;