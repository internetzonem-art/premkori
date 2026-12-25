import { useEffect, useState } from 'react';
import { Download, Maximize2, X } from 'lucide-react';
import type { MediaType } from '../types';
import { formatDuration } from '../lib/format';

interface SecureMediaProps {
  token: string;
  mediaId: string;
  mediaType: Exclude<MediaType, 'text'>;
  mediaName?: string;
  durationSec?: number;
  allowDownload?: boolean;
}

export function SecureMedia({
  token,
  mediaId,
  mediaType,
  mediaName,
  durationSec,
  allowDownload = false,
}: SecureMediaProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setFailed(false);
    setObjectUrl(null);

    fetch(`/api/media/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error('Media unavailable');
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [token, mediaId]);

  if (failed) {
    return (
      <div className="rounded-xl bg-black/5 px-3 py-2 text-xs text-[#738079] italic">
        Media unavailable
      </div>
    );
  }

  if (!objectUrl) {
    return (
      <div
        className={`rounded-xl bg-black/5 animate-pulse ${
          mediaType === 'audio' ? 'h-11 w-56' : 'h-44 w-56'
        }`}
      />
    );
  }

  if (mediaType === 'image') {
    return (
      <>
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="relative group block overflow-hidden rounded-xl cursor-pointer max-w-[280px]"
        >
          <img
            src={objectUrl}
            alt={mediaName || 'Shared photo'}
            className="max-h-72 w-full object-cover rounded-xl"
          />
          <span className="absolute bottom-2 right-2 h-7 w-7 rounded-lg bg-black/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="h-3.5 w-3.5" />
          </span>
        </button>

        {lightboxOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
            onClick={() => setLightboxOpen(false)}
            role="dialog"
            aria-modal="true"
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close photo"
              className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={objectUrl}
              alt={mediaName || 'Shared photo'}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] max-w-[92vw] object-contain rounded-xl"
            />
          </div>
        )}
      </>
    );
  }

  if (mediaType === 'video') {
    return (
      <div className="space-y-1.5">
        <video
          src={objectUrl}
          controls
          playsInline
          preload="metadata"
          className="max-h-72 w-full max-w-[300px] rounded-xl bg-black"
        />
        {allowDownload && (
          <a
            href={objectUrl}
            download={mediaName || `premkori-${mediaId}.webm`}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16A34A] hover:underline"
          >
            <Download className="h-3 w-3" />
            <span>Download video</span>
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 min-w-[220px] max-w-[280px]">
      <audio src={objectUrl} controls preload="metadata" className="w-full h-9" />
      <div className="flex items-center justify-between gap-2">
        {typeof durationSec === 'number' && durationSec > 0 ? (
          <span className="text-[10px] font-mono tabular-nums text-[#56635C]">
            {formatDuration(durationSec)}
          </span>
        ) : (
          <span />
        )}
        {allowDownload && (
          <a
            href={objectUrl}
            download={mediaName || `premkori-${mediaId}.webm`}
            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#16A34A] hover:underline"
          >
            <Download className="h-3 w-3" />
            <span>Download</span>
          </a>
        )}
      </div>
    </div>
  );
}
