import { createClient } from 'jsr:@supabase/supabase-js@2';

const BUCKET = 'chat-attachments';
const MAX_BODY_BYTES = 4096;
const SIGNED_URL_TTL_SECONDS = 5 * 60;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60 * 1000;
const MESSAGE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAFE_INLINE_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

const SAFE_INLINE_IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
]);

const allowedOrigins = (
  Deno.env.get('CHAT_ATTACHMENT_ALLOWED_ORIGINS')
  || Deno.env.get('BETTY_ALLOWED_ORIGINS')
  || 'http://localhost:5173,http://localhost:3000'
)
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function corsFor(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function json(body: unknown, status = 200, headers: Record<string, string> = corsFor(null)): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function allowRequest(userId: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

function isSafeInlineImage(type: unknown, name: unknown): boolean {
  const mime = typeof type === 'string' ? type.toLowerCase() : '';
  const extension = typeof name === 'string'
    ? (name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '')
    : '';
  return SAFE_INLINE_IMAGE_TYPES.has(mime) && SAFE_INLINE_IMAGE_EXTENSIONS.has(extension);
}

function extractStoragePath(raw: unknown, supabaseUrl: string): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  let encodedPath = value;

  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }

    let expectedOrigin: string;
    try {
      expectedOrigin = new URL(supabaseUrl).origin;
    } catch {
      return null;
    }
    if (url.origin !== expectedOrigin) return null;

    const prefixes = [
      `/storage/v1/object/public/${BUCKET}/`,
      `/storage/v1/object/sign/${BUCKET}/`,
      `/storage/v1/object/authenticated/${BUCKET}/`,
    ];
    const prefix = prefixes.find((candidate) => url.pathname.startsWith(candidate));
    if (!prefix) return null;
    encodedPath = url.pathname.slice(prefix.length);
  } else {
    encodedPath = value.replace(/^\/+/, '');
    if (encodedPath.startsWith(`${BUCKET}/`)) {
      encodedPath = encodedPath.slice(BUCKET.length + 1);
    }
  }

  let decoded = encodedPath;
  for (let i = 0; i < 2; i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return null;
    }
  }

  if (!decoded || decoded.includes('\\') || decoded.includes('\0')) return null;

  const segments = decoded.split('/');
  if (
    segments.length < 2
    || segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) return null;

  return decoded;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const cors = corsFor(origin);
  const send = (body: unknown, status = 200) => json(body, status, cors);

  const noStoreCors = { ...cors, 'Cache-Control': 'no-store' };

  if (origin && !allowedOrigins.includes(origin)) {
    return new Response('Forbidden', { status: 403, headers: noStoreCors });
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: noStoreCors });
  }

  if (req.method !== 'POST') {
    return send({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return send({ error: 'Service is not configured' }, 500);
    }

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return send({ error: 'Unauthorized' }, 401);
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) {
      return send({ error: 'Invalid token' }, 401);
    }

    if (!allowRequest(user.id)) {
      return send({ error: 'Too many requests' }, 429);
    }

    const declaredLength = Number(req.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return send({ error: 'Request too large' }, 413);
    }

    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return send({ error: 'Request too large' }, 413);
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return send({ error: 'Invalid JSON body' }, 400);
    }

    const kind = body?.kind;
    const messageId = body?.messageId;
    if (kind !== 'dm' && kind !== 'channel') {
      return send({ error: 'Invalid attachment context' }, 400);
    }
    if (typeof messageId !== 'string' || !MESSAGE_ID_RE.test(messageId)) {
      return send({ error: 'Invalid message id' }, 400);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    let attachmentUrl: unknown;
    let attachmentName: unknown;
    let attachmentType: unknown;
    let uploaderId: string | null;

    if (kind === 'dm') {
      const { data: message, error } = await userClient
        .from('direct_messages')
        .select('id, sender_id, recipient_id, attachment_url, attachment_name, attachment_type, deleted_at')
        .eq('id', messageId)
        .maybeSingle();

      if (error) throw error;
      if (
        !message
        || message.id !== messageId
        || message.deleted_at
        || !message.attachment_url
      ) {
        return send({ error: 'Attachment not found' }, 404);
      }
      if (message.sender_id !== user.id && message.recipient_id !== user.id) {
        return send({ error: 'Forbidden' }, 403);
      }

      attachmentUrl = message.attachment_url;
      attachmentName = message.attachment_name;
      attachmentType = message.attachment_type;
      uploaderId = message.sender_id;
    } else {
      const { data: message, error } = await userClient
        .from('messages')
        .select('id, channel_id, author_id, attachment_url, attachment_name, attachment_type, deleted_at')
        .eq('id', messageId)
        .maybeSingle();

      if (error) throw error;
      if (
        !message
        || message.id !== messageId
        || message.deleted_at
        || !message.attachment_url
      ) {
        return send({ error: 'Attachment not found' }, 404);
      }

      const { data: membership, error: membershipError } = await userClient
        .from('channel_members')
        .select('channel_id')
        .eq('channel_id', message.channel_id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (membershipError) throw membershipError;
      if (!membership) {
        return send({ error: 'Forbidden' }, 403);
      }

      attachmentUrl = message.attachment_url;
      attachmentName = message.attachment_name;
      attachmentType = message.attachment_type;
      uploaderId = message.author_id;
    }

    const path = extractStoragePath(attachmentUrl, supabaseUrl);
    if (!path || !uploaderId) {
      return send({ error: 'Attachment is unavailable' }, 400);
    }

    const ownerId = path.split('/')[0];
    if (!ownerId || ownerId !== uploaderId) {
      return send({ error: 'Forbidden' }, 403);
    }

    const inline = isSafeInlineImage(attachmentType, attachmentName);
    const rawDownloadName = typeof attachmentName === 'string' ? attachmentName.trim() : '';
    const downloadName = rawDownloadName
      ? rawDownloadName.replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 160)
      : true;

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signed, error: signedError } = await admin.storage
      .from(BUCKET)
      .createSignedUrl(
        path,
        SIGNED_URL_TTL_SECONDS,
        inline ? undefined : { download: downloadName }
      );

    if (signedError || !signed?.signedUrl) {
      throw signedError || new Error('Could not sign attachment URL');
    }

    return send({
      url: signed.signedUrl,
      expiresAt: new Date(Date.now() + SIGNED_URL_TTL_SECONDS * 1000).toISOString(),
    });
  } catch (error) {
    console.error('chat-attachment-url error:', error);
    return send({ error: 'Attachment service unavailable' }, 500);
  }
});
