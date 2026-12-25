import React, { useEffect, useState } from 'react';
import { getAuthToken, resolveApiUrl } from '../services/api';
import { Download, FileText, Loader2 } from 'lucide-react';

interface AuthMediaProps {
  src: string | null | undefined;
  mediaType: string;
  mimeType?: string | null;
  filename?: string | null;
  className?: string;
}

export const AuthMedia: React.FC<AuthMediaProps> = ({
  src,
  mediaType,
  mimeType,
  filename,
  className,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    let created = '';
    const controller = new AbortController();

    fetch(resolveApiUrl(src), {
      headers: (() => {
        const token = getAuthToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
      })(),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob) {
          if (!cancelled) setFailed(true);
          return;
        }
        created = URL.createObjectURL(blob);
        if (!cancelled) {
          setBlobUrl(created);
        } else {
          URL.revokeObjectURL(created);
        }
      })
      .catch((err) => {
        if (!cancelled && err?.name !== 'AbortError') setFailed(true);
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (created) URL.revokeObjectURL(created);
    };
  }, [src]);

  if (!src) return null;

  if (failed) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-[11px] text-slate-500">
        Media unavailable ({mediaType})
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-[11px] text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>Loading {mediaType}...</span>
      </div>
    );
  }

  if (mediaType === 'audio') {
    return <audio controls src={blobUrl} className={className || 'max-w-full h-9'} />;
  }

  if (mediaType === 'video') {
    return <video controls src={blobUrl} className={className || 'max-w-full max-h-56 rounded-lg'} />;
  }

  return (
    <a
      href={blobUrl}
      download={filename || `whatsapp_${mediaType}`}
      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
    >
      <div className="flex items-center gap-2 min-w-0">
        <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
        <span className="truncate">{filename || `${mediaType.toUpperCase()} Attachment`}</span>
        {mimeType && <span className="text-[10px] text-slate-400 shrink-0">{mimeType}</span>}
      </div>
      <Download className="h-3.5 w-3.5 shrink-0 text-slate-500" />
    </a>
  );
};
