-- ============================================================
-- 0011: Chat attachments — images & files in DMs and channels
-- Adds attachment columns to messages/direct_messages and a
-- public 'chat-attachments' storage bucket with RLS policies.
-- Run via: supabase db query --linked -f supabase/migrations/0011_chat_attachments.sql
-- ============================================================

-- ------------------------------------------------------------
-- 1) ATTACHMENT COLUMNS
-- ------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS attachment_url TEXT,
  ADD COLUMN IF NOT EXISTS attachment_name TEXT,
  ADD COLUMN IF NOT EXISTS attachment_type TEXT,
  ADD COLUMN IF NOT EXISTS attachment_size INTEGER;

ALTER TABLE public.direct_messages
  ADD COLUMN IF NOT EXISTS attachment_url TEXT,
  ADD COLUMN IF NOT EXISTS attachment_name TEXT,
  ADD COLUMN IF NOT EXISTS attachment_type TEXT,
  ADD COLUMN IF NOT EXISTS attachment_size INTEGER;

-- ------------------------------------------------------------
-- 2) STORAGE BUCKET (public read)
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('chat-attachments', 'chat-attachments', true, 10485760)
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 10485760;

-- ------------------------------------------------------------
-- 3) STORAGE POLICIES
--    Path convention: chat-attachments/{userId}/{filename}
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Public read chat-attachments" ON storage.objects;
CREATE POLICY "Public read chat-attachments"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'chat-attachments');

DROP POLICY IF EXISTS "Authenticated users can upload chat-attachments" ON storage.objects;
CREATE POLICY "Authenticated users can upload chat-attachments"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'chat-attachments' AND auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Owners can delete chat-attachments" ON storage.objects;
CREATE POLICY "Owners can delete chat-attachments"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'chat-attachments' AND auth.uid() = (storage.foldername(name))[1]::uuid);

-- ------------------------------------------------------------
-- DONE
-- ------------------------------------------------------------
SELECT 'Chat attachments ready: columns added, bucket + policies created.' AS status;