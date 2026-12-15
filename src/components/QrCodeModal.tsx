import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Lock, X } from 'lucide-react';
import type { LinkItem } from '../types';
import { copyToClipboard, getDirectUrl, getShareUrl } from '../utils/format';

interface QrCodeModalProps {
  link: LinkItem;
  onClose: () => void;
  onOpenShare: (slug: string) => void;
}

export function QrCodeModal({ link, onClose, onOpenShare }: QrCodeModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedField, setCopiedField] = useState<'share' | 'direct' | null>(null);

  const shareUrl = getShareUrl(link.slug);
  const directUrl = getDirectUrl(link.slug);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [shareUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCopy = async (text: string, field: 'share' | 'direct') => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="min-w-0">
            <h2 id="qr-modal-title" className="truncate text-base font-semibold text-slate-900">
              Share Link & QR Code
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">{link.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center">
          <div className="flex h-56 w-56 items-center justify-center rounded-lg border border-slate-200 bg-white p-3">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for ${link.title}`}
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="h-44 w-44 animate-pulse rounded bg-slate-100" />
            )}
          </div>
          <p className="mt-2.5 text-xs text-slate-500">
            Scan with any phone camera to open this link immediately
          </p>
        </div>

        <div className="mt-5 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600">Public Share Page</label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopy(shareUrl, 'share')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedField === 'share' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>

          {!link.hasPassword ? (
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Direct File / Raw URL
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={directUrl}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(directUrl, 'direct')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedField === 'direct' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>Password required before visitors can preview or download.</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenShare(link.slug);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open Public Page
          </button>
        </div>
      </div>
    </div>
  );
}
