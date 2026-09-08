import React from 'react';
import { File, Image as ImageIcon, Download, FileText, FileSpreadsheet, Archive, Music, Film } from 'lucide-react';

const formatSize = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getFileMeta = (type = '', name = '') => {
  if (type.startsWith('image/')) return { icon: ImageIcon, color: 'text-emerald-400' };
  if (type.includes('pdf')) return { icon: FileText, color: 'text-red-400' };
  if (type.includes('sheet') || type.includes('excel') || name.endsWith('.csv')) return { icon: FileSpreadsheet, color: 'text-green-400' };
  if (type.includes('audio/')) return { icon: Music, color: 'text-purple-400' };
  if (type.includes('video/')) return { icon: Film, color: 'text-cyan-400' };
  if (type.includes('zip') || type.includes('rar') || type.includes('tar') || type.includes('7z')) return { icon: Archive, color: 'text-amber-400' };
  return { icon: File, color: 'text-slate-300' };
};

const AttachmentCard = ({ attachment, compact = false }) => {
  if (!attachment?.url) return null;

  if (attachment.type?.startsWith('image/')) {
    return (
      <div className={`mt-2 ${compact ? '' : 'max-w-sm'}`}>
        <a href={attachment.url} target="_blank" rel="noopener noreferrer" className="block">
          <span className={`block overflow-hidden rounded-xl border border-white/10 bg-black/30 ${compact ? 'max-w-[180px]' : 'max-h-80'}`}>
            <img
              src={attachment.url}
              alt={attachment.name || 'image'}
              loading="lazy"
              className={`w-full object-cover ${compact ? 'h-24' : 'max-h-80'}`}
            />
          </span>
        </a>
        <p className="mt-1 text-[11px] text-white/40 truncate">{attachment.name}</p>
      </div>
    );
  }

  const { icon: Icon, color } = getFileMeta(attachment.type, attachment.name);
  return (
    <div className={`mt-2 ${compact ? '' : 'max-w-sm'}`}>
      <a
        href={attachment.url}
        target="_blank"
        rel="noopener noreferrer"
        download={attachment.name}
        className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] transition-colors px-3 py-2.5"
      >
        <span className="flex-shrink-0">
          <Icon className={`w-6 h-6 ${color}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-white/90 truncate">{attachment.name || 'Attachment'}</span>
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