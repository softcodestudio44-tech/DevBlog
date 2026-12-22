CREATE OR REPLACE FUNCTION public.publish_scheduled_posts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  UPDATE posts
  SET is_draft = false,
      scheduled_at = null,
      updated_at = now()
  WHERE is_draft = true
    AND scheduled_at is not null
    AND scheduled_at <= now();
END;
$$;

REVOKE ALL ON FUNCTION public.publish_scheduled_posts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_scheduled_posts() TO authenticated, service_role;

DROP POLICY IF EXISTS "Authenticated users can join channels" ON public.channel_members;
CREATE POLICY "Users can join channels as themselves"
  ON public.channel_members FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);
