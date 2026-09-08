-- ============================================================
-- 0009: Fix missing admin RLS policies
-- The live DB was missing admin clauses on several DELETE/UPDATE
-- policies, and channels had no DELETE/UPDATE policies at all.
-- Effects: admin "Clear channel" deleted 0 rows, admin couldn't
-- delete channels or edit channel rules, admin couldn't delete
-- others' posts/comments/messages.
-- Run via: supabase db query --linked -f supabase/migrations/0009_fix_admin_rls.sql
-- ============================================================

-- ------------------------------------------------------------
-- 1) MESSAGES: admin can hard-delete any message
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Authors can delete own messages" ON public.messages;
CREATE POLICY "Authors can delete own messages"
  ON public.messages FOR DELETE USING (
    auth.uid() = author_id
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 2) DIRECT_MESSAGES: admin can hard-delete any DM
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Users can delete own DMs" ON public.direct_messages;
CREATE POLICY "Users can delete own DMs"
  ON public.direct_messages FOR DELETE USING (
    auth.uid() = sender_id
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 3) POSTS: admin can delete any post
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Authors can delete own posts" ON public.posts;
CREATE POLICY "Authors can delete own posts"
  ON public.posts FOR DELETE USING (
    auth.uid() = author_id
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 4) COMMENTS: author, post owner, or admin can delete
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Authors can delete own comments" ON public.comments;
CREATE POLICY "Authors can delete own comments"
  ON public.comments FOR DELETE USING (
    auth.uid() = author_id
    OR EXISTS (SELECT 1 FROM public.posts WHERE id = post_id AND author_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 5) CHANNELS: admin can delete any channel
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can delete channels" ON public.channels;
CREATE POLICY "Admins can delete channels"
  ON public.channels FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 6) CHANNELS: admin or creator can update (edit rules/topic)
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Admins or creators can update channels" ON public.channels;
CREATE POLICY "Admins or creators can update channels"
  ON public.channels FOR UPDATE USING (
    auth.uid() = created_by
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 7) POSTS: update policy already has admin, but ensure it
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Authors can update own posts" ON public.posts;
CREATE POLICY "Authors can update own posts"
  ON public.posts FOR UPDATE USING (
    auth.uid() = author_id
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- DONE
-- ------------------------------------------------------------
SELECT 'Admin RLS policies fixed for messages, DMs, posts, comments, channels.' AS status;