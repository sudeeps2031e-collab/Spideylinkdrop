import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Lock,
  X,
} from 'lucide-react';
import { fetchDashboardPreview, resolveFallbackBlobUrl } from '../api/client';
import type { DashboardFilePreview, LinkItem } from '../types';
import {
  copyToClipboard,
  formatBytes,
  formatShortDate,
  getKindLabel,
  getShareUrl,
} from '../utils/format';
import { CodeViewer } from './CodeViewer';

interface FilePreviewModalProps {
  link: LinkItem;
  onClose: () => void;
  onOpenShare: (slug: string) => void;
}

export function FilePreviewModal({ link, onClose, onOpenShare }: FilePreviewModalProps) {
  const [preview, setPreview] = useState<DashboardFilePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [fallbackBlobUrl, setFallbackBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;
    setLoading(true);
    setError(null);
    fetchDashboardPreview(link.slug)
      .then(async (data) => {
        if (!active) return;
        setPreview(data);
        const blobUrl = await resolveFallbackBlobUrl(link.slug);
        if (active && blobUrl) {
          createdBlobUrl = blobUrl;
          setFallbackBlobUrl(blobUrl);
        } else if (blobUrl) {
          URL.revokeObjectURL(blobUrl);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [link.slug]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCopyShareUrl = async () => {
    const ok = await copyToClipboard(getShareUrl(link.slug));
    if (ok) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  const contentUrl = fallbackBlobUrl || `/api/links/${encodeURIComponent(link.slug)}/content`;
  const downloadUrl = fallbackBlobUrl || `/api/links/${encodeURIComponent(link.slug)}/download`;

  const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
  const isRasterImage =
    link.kind === 'image' &&
    ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'].includes(
      baseMime
    );
  const isPdf = baseMime === 'application/pdf';
  const isAudio = baseMime.startsWith('audio/');
  const isVideo = baseMime.startsWith('video/');

  const safeTargetUrl =
    preview?.targetUrl && /^https?:\/\//i.test(preview.targetUrl) ? preview.targetUrl : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                {link.kind === 'image' ? (
                  <ImageIcon className="h-4 w-4" />
                ) : link.kind === 'url' ? (
                  <Globe className="h-4 w-4" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
              </div>
              <h2 id="preview-modal-title" className="truncate text-base font-semibold text-slate-900">
                {link.title}
              </h2>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>{getKindLabel(link.kind, link.mimeType)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatBytes(link.sizeBytes)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">/s/{link.slug}</span>
              {link.expiresAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Expires {formatShortDate(link.expiresAt)}</span>
                </>
              )}
              {link.hasPassword && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                    <Lock className="h-3 w-3" />
                    Password protected
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyShareUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              {copiedUrl ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied Link
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenShare(link.slug);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Public Page
            </button>

            {link.kind !== 'url' && (
              <a
                href={downloadUrl}
                download={link.fileName || undefined}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-6">
          {loading ? (
            <div className="h-72 w-full animate-pulse rounded-lg bg-slate-100" />
          ) : error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          ) : preview?.isCodePreviewable && typeof preview.textContent === 'string' ? (
            <CodeViewer
              content={preview.textContent}
              fileName={preview.fileName || `${preview.slug}.txt`}
              languageLabel={preview.languageLabel}
              sizeBytes={preview.sizeBytes}
              downloadUrl={downloadUrl}
              maxHeightClass="max-h-[62vh]"
            />
          ) : isRasterImage ? (
            <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-4">
              <img
                src={contentUrl}
                alt={link.title}
                className="max-h-[60vh] w-auto rounded object-contain"
              />
            </div>
          ) : isPdf ? (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
              <iframe src={contentUrl} title={link.title} className="h-[62vh] w-full" />
            </div>
          ) : isVideo ? (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-black">
              <video src={contentUrl} controls className="max-h-[60vh] w-full" />
            </div>
          ) : isAudio ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6">
              <audio src={contentUrl} controls className="w-full" />
            </div>
          ) : link.kind === 'url' && safeTargetUrl ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6">
              <p className="text-xs font-medium text-slate-500">Destination URL</p>
              <p className="mt-1.5 font-mono text-sm text-blue-700 break-all">{safeTargetUrl}</p>
              <a
                href={safeTargetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Visit Destination
              </a>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500">
                <FileText className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-900">
                {link.fileName || link.title}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Binary file preview isn&apos;t available for this format ({link.mimeType}). Use Download
                above to save it directly.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
