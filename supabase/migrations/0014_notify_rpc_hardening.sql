CREATE OR REPLACE FUNCTION public.notify(
  p_user_id uuid,
  p_type text,
  p_message text,
  p_source_id text DEFAULT NULL,
  p_source_type text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _recent integer;
BEGIN
  IF _caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF p_actor_id IS DISTINCT FROM _caller THEN
    RAISE EXCEPTION 'Notification actor must match the authenticated user'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR p_type IS NULL OR p_message IS NULL THEN
    RAISE EXCEPTION 'Invalid notification payload'
      USING ERRCODE = '22023';
  END IF;

  IF length(p_message) = 0
     OR length(p_message) > 500
     OR p_type !~ '^[a-z][a-z_]{0,31}$'
     OR (p_source_id IS NOT NULL AND length(p_source_id) > 100)
     OR (p_source_type IS NOT NULL AND length(p_source_type) > 32) THEN
    RAISE EXCEPTION 'Invalid notification payload'
      USING ERRCODE = '22023';
  END IF;

  IF p_user_id = _caller THEN
    RETURN;
  END IF;

  SELECT count(*) INTO _recent
  FROM public.notifications
  WHERE actor_id = _caller
    AND created_at > now() - interval '1 minute';

  IF _recent >= 20 THEN
    RAISE EXCEPTION 'Too many notifications, please slow down'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.notifications (user_id, type, message, source_id, source_type, actor_id)
  VALUES (p_user_id, p_type, p_message, p_source_id, p_source_type, p_actor_id);
END;
$$;

REVOKE ALL ON FUNCTION public.notify(uuid, text, text, text, text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.notify(uuid, text, text, text, text, uuid) TO authenticated;
