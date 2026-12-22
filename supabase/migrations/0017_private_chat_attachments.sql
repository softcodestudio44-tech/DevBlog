-- ============================================================
-- 0017: Private chat attachments
-- Makes the chat-attachments bucket private, restricts new
-- uploads by size and MIME type, and locks message identity,
-- routing, and attachment fields (plus DM content) so users
-- cannot redirect signed URLs at another user's attachment.
--
-- Apply only after the chat-attachment-url Edge Function and the
-- signed-URL frontend are deployed and verified.
-- ============================================================

-- ------------------------------------------------------------
-- 1) DIRECT MESSAGE IMMUTABILITY
--    Recipients may only mark messages read; senders/admins may
--    soft-delete. Routing, content, and attachment metadata stay
--    immutable so the Edge Function can trust the row.
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'direct_messages_no_self_dm'
      AND conrelid = 'public.direct_messages'::regclass
  ) THEN
    ALTER TABLE public.direct_messages
      ADD CONSTRAINT direct_messages_no_self_dm
      CHECK (sender_id <> recipient_id) NOT VALID;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.protect_direct_message_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role') THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.content IS DISTINCT FROM OLD.content
     OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url
     OR NEW.attachment_name IS DISTINCT FROM OLD.attachment_name
     OR NEW.attachment_type IS DISTINCT FROM OLD.attachment_type
     OR NEW.attachment_size IS DISTINCT FROM OLD.attachment_size
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Direct message content and routing fields cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     AND auth.uid() IS DISTINCT FROM OLD.sender_id
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles
       WHERE id = auth.uid() AND role = 'admin'
     ) THEN
    RAISE EXCEPTION 'Only the sender or an admin can delete a direct message'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.read_at IS DISTINCT FROM OLD.read_at
     AND auth.uid() IS DISTINCT FROM OLD.recipient_id THEN
    RAISE EXCEPTION 'Only the recipient can mark a direct message as read'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_direct_message_fields_trigger ON public.direct_messages;
CREATE TRIGGER protect_direct_message_fields_trigger
  BEFORE UPDATE ON public.direct_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_direct_message_fields();

-- ------------------------------------------------------------
-- 2) CHANNEL MESSAGE IMMUTABILITY
--    Only content, read_at, and deleted_at may change through the
--    API. Identity, routing, attachment metadata, timestamps, and
--    any future columns stay immutable so the Edge Function can
--    trust the row. Admins are not exempt.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_channel_message_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role') THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(OLD) - ARRAY['content', 'deleted_at', 'read_at'])
     IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['content', 'deleted_at', 'read_at']) THEN
    RAISE EXCEPTION 'Channel message identity, routing, and attachment fields cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_channel_message_fields_trigger ON public.messages;
CREATE TRIGGER protect_channel_message_fields_trigger
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_channel_message_fields();

DROP POLICY IF EXISTS "Users can update own messages" ON public.messages;
CREATE POLICY "Users can update own messages"
  ON public.messages FOR UPDATE
  USING (
    auth.uid() = author_id
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  )
  WITH CHECK (
    auth.uid() = author_id
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- ------------------------------------------------------------
-- 3) PRIVATE STORAGE BUCKET
-- ------------------------------------------------------------
UPDATE storage.buckets
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY[
      'image/jpeg',
      'image/png',
      'image/gif',
      'image/webp',
      'application/pdf',
      'text/plain',
      'text/csv',
      'text/markdown',
      'application/json',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/zip',
      'application/x-zip-compressed',
      'application/gzip',
      'application/x-tar',
      'application/vnd.rar',
      'application/x-rar-compressed',
      'application/x-7z-compressed',
      'audio/mpeg',
      'audio/wav',
      'audio/ogg',
      'audio/webm',
      'video/mp4',
      'video/webm',
      'video/quicktime'
    ]::text[]
WHERE id = 'chat-attachments';

DROP POLICY IF EXISTS "Public read chat-attachments" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can read chat-attachments" ON storage.objects;

DROP POLICY IF EXISTS "Authenticated users can upload chat-attachments" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload own chat-attachments" ON storage.objects;
CREATE POLICY "Authenticated users can upload own chat-attachments"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND auth.role() = 'authenticated'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Owners can delete chat-attachments" ON storage.objects;
CREATE POLICY "Owners can delete chat-attachments"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'chat-attachments'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

SELECT 'Chat attachments are private and message integrity is protected; signed URLs are required.' AS status;
