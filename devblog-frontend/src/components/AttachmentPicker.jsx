import React, { useRef } from 'react';
import { Paperclip, X, File, Image as ImageIcon } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { CHAT_ATTACHMENT_ACCEPT, validateChatAttachment } from '../lib/storage';

const AttachmentPicker = ({ attachment, onSelect, onRemove, disabled = false }) => {
  const inputRef = useRef(null);
  const { toast } = useToast();

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validation = validateChatAttachment(file);
    if (!validation.ok) {
      toast({ type: 'notification', title: 'Attachment not allowed', body: validation.error });
      return;
    }
    onSelect(file);
  };

  const AttachmentIcon = attachment?.type?.startsWith('image/') ? ImageIcon : File;

  return (
    <>
      <input ref={inputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={handleFile} />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="p-2.5 rounded-full hover:bg-white/5 text-white/30 hover:text-white/60 transition-colors flex-shrink-0 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-white/30"
        title="Attach a file or image"
        aria-label="Attach a file or image"
      >
        <Paperclip className="w-5 h-5" />
      </button>

      {attachment && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-primary/20 bg-primary/[0.06] min-w-0">
          <AttachmentIcon className="w-4 h-4 text-primary-300 flex-shrink-0" />
          <span className="text-xs text-white/80 truncate max-w-[160px]">{attachment.name}</span>
          <span className="text-[10px] text-white/40 flex-shrink-0">
            {(attachment.size / 1024).toFixed(0)} KB
          </span>
          <button
            type="button"
            onClick={onRemove}
            className="p-0.5 rounded-full hover:bg-white/10 text-white/50 hover:text-white transition-colors flex-shrink-0"
            aria-label="Remove attachment"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};

export default AttachmentPicker;