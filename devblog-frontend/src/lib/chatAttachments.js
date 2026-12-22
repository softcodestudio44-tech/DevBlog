import { supabase } from './supabase';

const MESSAGE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_SAFETY_MS = 30 * 1000;
const CACHE_MAX_ENTRIES = 500;
const DEFAULT_SIGNED_URL_TTL_MS = 5 * 60 * 1000;

const cache = new Map();
const inflight = new Map();
let cacheScope = 'anonymous';

export const setChatAttachmentCacheScope = (userId) => {
  const next = userId || 'anonymous';
  if (next === cacheScope) return;
  cacheScope = next;
  cache.clear();
  inflight.clear();
};

export const clearChatAttachmentCache = () => setChatAttachmentCacheScope(null);

export const isChatAttachmentMessageId = (value) =>
  typeof value === 'string' && MESSAGE_ID_RE.test(value);

const isAttachmentKind = (kind) => kind === 'dm' || kind === 'channel';

const toRequestError = async (error) => {
  const status = Number(error?.context?.status) || 0;
  let message = 'Could not load attachment.';

  try {
    const payload = await error.context?.json?.();
    if (payload?.error) message = payload.error;
  } catch {
    message = 'Could not load attachment.';
  }

  const requestError = new Error(message);
  requestError.status = status;
  return requestError;
};

const pruneCache = () => {
  if (cache.size <= CACHE_MAX_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
};

export const getSignedChatAttachmentUrl = async ({ kind, messageId, forceRefresh = false }) => {
  if (!isAttachmentKind(kind)) throw new Error('Invalid attachment context.');
  if (!isChatAttachmentMessageId(messageId)) throw new Error('Attachment is not ready yet.');

  const scope = cacheScope;
  const key = `${scope}:${kind}:${messageId}`;
  if (forceRefresh) cache.delete(key);

  const cached = cache.get(key);
  if (cached && cached.expiresAt - CACHE_SAFETY_MS > Date.now()) return cached;

  const pending = inflight.get(key);
  if (pending) return pending;

  const request = (async () => {
    const { data, error } = await supabase.functions.invoke('chat-attachment-url', {
      body: { kind, messageId },
    });
    if (error) throw await toRequestError(error);
    if (!data?.url) throw new Error(data?.error || 'Could not load attachment.');

    const parsedExpiry = Date.parse(data.expiresAt);
    const entry = {
      url: data.url,
      expiresAt: Number.isFinite(parsedExpiry)
        ? parsedExpiry
        : Date.now() + DEFAULT_SIGNED_URL_TTL_MS,
    };

    if (cacheScope === scope) {
      cache.set(key, entry);
      pruneCache();
    }
    return entry;
  })();

  inflight.set(key, request);
  try {
    return await request;
  } finally {
    inflight.delete(key);
  }
};
