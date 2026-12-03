import React, { useEffect, useState } from 'react';
import { getAuthToken, resolveApiUrl } from '../services/api';

interface AuthImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
}

export const AuthImage: React.FC<AuthImageProps> = ({ src, alt, className }) => {
  const [fetched, setFetched] = useState<{ src: string; url: string } | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const isDirect = !!src && (src.startsWith('data:') || src.startsWith('blob:'));

  useEffect(() => {
    if (!src || isDirect) return;

    let cancelled = false;
    let createdUrl = '';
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
          if (!cancelled) setFailedSrc(src);
          return;
        }
        createdUrl = URL.createObjectURL(blob);
        if (!cancelled) {
          setFetched({ src, url: createdUrl });
        } else {
          URL.revokeObjectURL(createdUrl);
        }
      })
      .catch((err) => {
        if (!cancelled && err?.name !== 'AbortError') {
          setFailedSrc(src);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src, isDirect]);

  const displayUrl = isDirect ? src : fetched?.src === src ? fetched.url : '';
  if (!displayUrl) {
    if (src && failedSrc === src) {
      return (
        <div className={`${className || ''} flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-400`}>
          Image unavailable
        </div>
      );
    }
    return <div className={`${className || ''} bg-slate-100 dark:bg-slate-800 animate-pulse`} />;
  }

  return <img src={displayUrl} alt={alt} className={className} />;
};
