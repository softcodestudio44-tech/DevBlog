-- ============================================================
-- 0012: Fast, correct notifications + channel membership
--
-- 1) channel_members table: tracks everyone who participates in
--    a channel so the group-chat trigger can notify only real
--    members (O(members)) instead of scanning ALL messages
--    (O(history)) on every insert — the main cause of chat lag.
-- 2) Rewrites notify_channel_message() to be cheap + correct.
-- 3) New triggers: notify followers on new post, notify admins
--    when someone new joins DevBlog.
--
-- Run via: supabase db query --linked -f supabase/migrations/0012_channel_members_notifications.sql
-- ============================================================

-- ------------------------------------------------------------
-- 1) CHANNEL MEMBERSHIP
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_members (
  channel_id UUID NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_members_user ON public.channel_members(user_id);

-- Backfill from existing messages (everyone who has posted is a member)
INSERT INTO public.channel_members (channel_id, user_id)
SELECT DISTINCT channel_id, author_id FROM public.messages
ON CONFLICT (channel_id, user_id) DO NOTHING;

ALTER TABLE public.channel_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Channel members are viewable by everyone" ON public.channel_members;
CREATE POLICY "Channel members are viewable by everyone"
  ON public.channel_members FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated users can join channels" ON public.channel_members;
CREATE POLICY "Authenticated users can join channels"
  ON public.channel_members FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- ------------------------------------------------------------
-- 2) EFFICIENT CHANNEL MESSAGE NOTIFICATION
--    Adds the author as a member, then pings existing members.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_channel_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  _channel_name text;
  _author_name text;
BEGIN
  SELECT name INTO _channel_name FROM public.channels WHERE id = NEW.channel_id;
  SELECT name INTO _author_name FROM public.profiles WHERE id = NEW.author_id;

  -- The author is now a member of this channel.
  INSERT INTO public.channel_members (channel_id, user_id)
  VALUES (NEW.channel_id, NEW.author_id)
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  -- Notify the rest of the channel's members (cheap, bounded by membership).
  INSERT INTO public.notifications (user_id, type, message, source_id, source_type, actor_id)
  SELECT
    cm.user_id,
    'channel',
    coalesce(_author_name, 'Someone') || ' posted in #' || coalesce(_channel_name, 'Community'),
    NEW.channel_id::text,
    'channel',
    NEW.author_id
  FROM public.channel_members cm
  WHERE cm.channel_id = NEW.channel_id
    AND cm.user_id <> NEW.author_id;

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
-- 3) NEW POST → notify the author's followers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_new_post()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _author_name text;
BEGIN
  IF NEW.is_draft THEN
    RETURN NEW;
  END IF;

  SELECT name INTO _author_name FROM public.profiles WHERE id = NEW.author_id;

  INSERT INTO public.notifications (user_id, type, message, source_id, source_type, actor_id)
  SELECT
    f.follower_id,
    'post',
    coalesce(_author_name, 'Someone') || ' published a new post',
    NEW.id::text,
    'post',
    NEW.author_id
  FROM public.follows f
  WHERE f.following_id = NEW.author_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_new_post_trigger ON public.posts;
CREATE TRIGGER notify_new_post_trigger
  AFTER INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_new_post();

-- ------------------------------------------------------------
-- 4) NEW MEMBER → notify admins
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_new_member()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, message, source_id, source_type, actor_id)
  SELECT
    p.id,
    'join',
    NEW.name || ' joined DevBlog',
    NEW.id::text,
    'user',
    NEW.id
  FROM public.profiles p
  WHERE p.role = 'admin'
    AND p.id <> NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_new_member_trigger ON public.profiles;
CREATE TRIGGER notify_new_member_trigger
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_new_member();

-- ------------------------------------------------------------
-- 5) Publish channel_members for realtime member presence
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'channel_members'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_members;
  END IF;
END $$;

-- ------------------------------------------------------------
-- DONE
-- ------------------------------------------------------------
SELECT 'Channel membership + fast notifications deployed.' AS status;