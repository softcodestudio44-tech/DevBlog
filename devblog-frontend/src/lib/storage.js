import { supabase } from './supabase';

export const CHAT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

const CHAT_MIME_BY_EXTENSION = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/json',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'video/webm',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

export const CHAT_ATTACHMENT_ALLOWED_MIME_TYPES = [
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
  'video/quicktime',
];

export const CHAT_ATTACHMENT_ACCEPT = CHAT_ATTACHMENT_ALLOWED_MIME_TYPES.join(',');

const ALLOWED_CHAT_MIME_TYPES = new Set(CHAT_ATTACHMENT_ALLOWED_MIME_TYPES);

const getFileExtension = (name = '') => {
  const base = name.split(/[\\/]/).pop() || '';
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return (ext || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
};

const generateUniqueName = (file) => {
  const ext = getFileExtension(file.name) || 'bin';
  const timestamp = Date.now();
  const random = Math.random().toString(36).slice(2, 10);
  return `${timestamp}-${random}.${ext}`;
};

export const validateChatAttachment = (file) => {
  if (!file) return { ok: false, error: 'Choose a file to attach.' };
  if (!file.size) return { ok: false, error: 'This file is empty.' };
  if (file.size > CHAT_ATTACHMENT_MAX_BYTES) {
    return { ok: false, error: 'Attachments are limited to 10 MB.' };
  }

  const extension = getFileExtension(file.name);
  const inferredType = CHAT_MIME_BY_EXTENSION[extension];
  if (!inferredType) {
    return { ok: false, error: 'This file type is not supported.' };
  }

  let declaredType = (file.type || '').toLowerCase();
  if (declaredType === 'application/octet-stream') declaredType = '';
  if (declaredType && !ALLOWED_CHAT_MIME_TYPES.has(declaredType)) {
    return { ok: false, error: 'This file type is not supported.' };
  }

  return {
    ok: true,
    extension,
    contentType: declaredType || inferredType,
  };
};

export const getPublicUrl = (bucket, path) =>
  supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;

export const uploadFiles = async (bucket, folder, files) => {
  const urls = [];

  for (const file of files) {
    const path = `${folder}/${generateUniqueName(file)}`;
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type,
    });
    if (error) throw error;
    urls.push(getPublicUrl(bucket, path));
  }

  return urls;
};

export const uploadAvatar = async (userId, file) => {
  const [url] = await uploadFiles('avatars', userId, [file]);
  return url;
};

export const uploadCover = async (userId, file) => {
  const [url] = await uploadFiles('covers', userId, [file]);
  return url;
};

// Upload a chat attachment (DM or channel message). Returns metadata
// to store alongside the message so recipients can render it.
export const uploadChatFile = async (userId, file) => {
  const validation = validateChatAttachment(file);
  if (!validation.ok) throw new Error(validation.error);

  const bucket = 'chat-attachments';
  const folder = `${userId}/chat`;
  const path = `${folder}/${generateUniqueName(file)}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    cacheControl: '0',
    upsert: false,
    contentType: validation.contentType,
  });
  if (error) throw error;
  return {
    url: getPublicUrl(bucket, path),
    name: file.name,
    type: validation.contentType,
    size: file.size,
  };
};
