import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  File,
  Image as ImageIcon,
  Download,
  FileText,
  FileSpreadsheet,
  Archive,
  Music,
  Film,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { getSignedChatAttachmentUrl, isChatAttachmentMessageId } from '../lib/chatAttachments';

const SIGNED_URL_REFRESH_LEAD_MS = 60 * 1000;

const formatSize = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getFileMeta = (type, name) => {
  const mime = typeof type === 'string' ? type.toLowerCase() : '';
  const filename = typeof name === 'string' ? name.toLowerCase() : '';
  if (mime.startsWith('image/')) return { icon: ImageIcon, color: 'text-emerald-400' };
  if (mime.includes('pdf')) return { icon: FileText, color: 'text-red-400' };
  if (mime.includes('sheet') || mime.includes('excel') || filename.endsWith('.csv')) return { icon: FileSpreadsheet, color: 'text-green-400' };
  if (mime.startsWith('audio/')) return { icon: Music, color: 'text-purple-400' };
  if (mime.startsWith('video/')) return { icon: Film, color: 'text-cyan-400' };
  if (mime.includes('zip') || mime.includes('rar') || mime.includes('tar') || mime.includes('7z')) return { icon: Archive, color: 'text-amber-400' };
  return { icon: File, color: 'text-slate-300' };
};

const getErrorMessage = (error) => {
  const status = Number(error?.status);
  if (status === 401) return 'Sign in to view this attachment.';
  if (status === 403) return 'You no longer have access to this attachment.';
  if (status === 404) return 'This attachment is no longer available.';
  if (status === 429) return 'Too many requests. Try again shortly.';
  return 'Attachment unavailable.';
};

const RetryButton = ({ onRetry }) => (
  <button
    type="button"
    onClick={onRetry}
    className="inline-flex items-center gap-1 text-[10px] font-medium text-primary-300 hover:text-primary-200 transition-colors"
  >
    <RefreshCw className="w-3 h-3" />
    Retry
  </button>
);

const AttachmentCard = ({ attachment, compact = false, messageId, kind }) => {
  const [url, setUrl] = useState(null);
  const [expiresAt, setExpiresAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const requestRef = useRef(0);

  const hasMessageId = typeof messageId === 'string' && messageId.length > 0;
  const canResolve = hasMessageId
    && isChatAttachmentMessageId(messageId)
    && (kind === 'dm' || kind === 'channel');
  const pending = hasMessageId && !canResolve;

  const resolve = useCallback(async (forceRefresh = false) => {
    if (!canResolve) return null;

    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError(null);

    try {
      const data = await getSignedChatAttachmentUrl({ kind, messageId, forceRefresh });
      if (requestRef.current !== requestId) return null;
      setUrl(data.url);
      setExpiresAt(data.expiresAt);
      setLoading(false);
      return data.url;
    } catch (err) {
      if (requestRef.current !== requestId) return null;
      setUrl(null);
      setExpiresAt(0);
      setLoading(false);
      setError(getErrorMessage(err));
      return null;
    }
  }, [canResolve, kind, messageId]);

  useEffect(() => {
    if (!attachment?.url) return undefined;

    if (!hasMessageId) {
      setUrl(attachment.url);
      setExpiresAt(0);
      setLoading(false);
      setError(null);
      return undefined;
    }

    if (!canResolve) {
      setUrl(null);
      setExpiresAt(0);
      setLoading(false);
      setError(null);
      return undefined;
    }

    setUrl(null);
    setExpiresAt(0);
    setLoading(true);
    setError(null);
    resolve();

    return () => {
      requestRef.current += 1;
    };
  }, [attachment?.url, canResolve, hasMessageId, resolve]);

  useEffect(() => {
    if (!expiresAt) return undefined;
    const delay = Math.max(expiresAt - Date.now() - SIGNED_URL_REFRESH_LEAD_MS, 1000);
    const timer = window.setTimeout(() => {
      resolve(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [expiresAt, resolve]);

  if (!attachment?.url) return null;

  const attachmentType = typeof attachment.type === 'string' ? attachment.type.toLowerCase() : '';
  const attachmentName = typeof attachment.name === 'string' ? attachment.name : '';

  if (attachmentType.startsWith('image/')) {
    return (
      <div className={`mt-2 ${compact ? '' : 'max-w-sm'}`}>
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="block">
            <span className={`block overflow-hidden rounded-xl border border-white/10 bg-black/30 ${compact ? 'max-w-[180px]' : 'max-h-80'}`}>
              <img
                src={url}
                alt={attachmentName || 'image'}
                loading="lazy"
                className={`w-full object-cover ${compact ? 'h-24' : 'max-h-80'}`}
              />
            </span>
          </a>
        ) : (
          <div className={`flex items-center justify-center rounded-xl border border-white/10 bg-black/30 ${compact ? 'h-24 max-w-[180px]' : 'h-40 max-w-sm'}`}>
            {pending || loading ? (
              <Loader2 className="w-5 h-5 text-white/30 animate-spin" />
            ) : (
              <ImageIcon className="w-6 h-6 text-white/20" />
            )}
          </div>
        )}
        <div className="mt-1 flex items-center gap-2 min-w-0">
          <p className="text-[11px] text-white/40 truncate">
            {error || (pending ? 'Preparing attachment...' : loading ? 'Loading attachment...' : attachmentName)}
          </p>
          {error && <RetryButton onRetry={() => resolve(true)} />}
        </div>
      </div>
    );
  }

  const { icon: Icon, color } = getFileMeta(attachmentType, attachmentName);

  if (!url) {
    return (
      <div className={`mt-2 ${compact ? '' : 'max-w-sm'}`}>
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
          <span className="flex-shrink-0">
            <Icon className={`w-6 h-6 ${color}`} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium text-white/90 truncate">{attachmentName || 'Attachment'}</span>
            <span className="flex items-center gap-2 text-[10px] text-white/40">
              {attachment.size != null && <span>{formatSize(attachment.size)}</span>}
              <span className="truncate">
                {error || (pending ? 'Preparing attachment...' : 'Loading attachment...')}
              </span>
            </span>
          </span>
          {error ? (
            <RetryButton onRetry={() => resolve(true)} />
          ) : (
            <Loader2 className="w-4 h-4 text-white/40 animate-spin flex-shrink-0" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`mt-2 ${compact ? '' : 'max-w-sm'}`}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        download={attachmentName || undefined}
        className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] transition-colors px-3 py-2.5"
      >
        <span className="flex-shrink-0">
          <Icon className={`w-6 h-6 ${color}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-white/90 truncate">{attachmentName || 'Attachment'}</span>
          {attachment.size != null && (
            <span className="text-[10px] text-white/40">{formatSize(attachment.size)}</span>
          )}
        </span>
        <Download className="w-4 h-4 text-white/40 flex-shrink-0" />
      </a>
    </div>
  );
};

export default AttachmentCard;
