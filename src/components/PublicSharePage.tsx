import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
} from 'lucide-react';
import {
  fetchPublicShare,
  resolveFallbackBlobUrl,
  unlockPublicShare,
} from '../api/client';
import type { PublicShareInfo } from '../types';
import {
  copyToClipboard,
  formatBytes,
  formatShortDate,
  formatTimeRemaining,
  getDirectUrl,
  getKindLabel,
  getShareUrl,
} from '../utils/format';
import { CodeViewer } from './CodeViewer';

interface PublicSharePageProps {
  slug: string;
  onBackToDashboard: () => void;
}

export function PublicSharePage({ slug, onBackToDashboard }: PublicSharePageProps) {
  const [info, setInfo] = useState<PublicShareInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);

  // Unlock state held strictly in memory
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockToken, setUnlockToken] = useState<string | null>(null);

  // Unlocked content overrides
  const [unlockedText, setUnlockedText] = useState<string | null>(null);
  const [unlockedUrl, setUnlockedUrl] = useState<string | null>(null);
  const [localDownloads, setLocalDownloads] = useState<number>(0);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [fallbackBlobUrl, setFallbackBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;
    setLoading(true);
    setNotFoundError(null);
    setUnlockToken(null);
    setUnlockedText(null);
    setUnlockedUrl(null);
    setPasswordInput('');
    setUnlockError(null);
    setFallbackBlobUrl(null);

    fetchPublicShare(slug)
      .then(async (data) => {
        if (!active) return;
        setInfo(data);
        setLocalDownloads(data.downloadCount);
        if (typeof data.textContent === 'string') {
          setUnlockedText(data.textContent);
        }
        if (typeof data.targetUrl === 'string') {
          setUnlockedUrl(data.targetUrl);
        }
        const blobUrl = await resolveFallbackBlobUrl(slug);
        if (active && blobUrl) {
          createdBlobUrl = blobUrl;
          setFallbackBlobUrl(blobUrl);
        } else if (blobUrl) {
          URL.revokeObjectURL(blobUrl);
        }
      })
      .catch((err) => {
        if (!active) return;
        setNotFoundError(err instanceof Error ? err.message : 'Link not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [slug]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordInput) {
      setUnlockError('Enter the password to unlock this link.');
      return;
    }
    setUnlocking(true);
    setUnlockError(null);
    try {
      const res = await unlockPublicShare(slug, passwordInput);
      setUnlockToken(res.token);
      if (typeof res.textContent === 'string') {
        setUnlockedText(res.textContent);
      }
      if (typeof res.targetUrl === 'string') {
        setUnlockedUrl(res.targetUrl);
      }
      setPasswordInput('');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    }
  };

  const tokenQuery = unlockToken ? `?token=${encodeURIComponent(unlockToken)}` : '';
  const contentUrl =
    fallbackBlobUrl || `/api/shares/${encodeURIComponent(slug)}/content${tokenQuery}`;
  const downloadUrl =
    fallbackBlobUrl || `/api/shares/${encodeURIComponent(slug)}/download${tokenQuery}`;

  const isUnavailable =
    info !== null &&
    (info.status === 'expired' || info.status === 'revoked' || info.status === 'limit_reached');

  const isLocked = info !== null && info.hasPassword && !unlockToken;
  const safeExternalUrl =
    unlockedUrl && /^https?:\/\//i.test(unlockedUrl) ? unlockedUrl : null;

  const baseMime = (info?.mimeType || '').split(';')[0].trim().toLowerCase();
  const isPreviewImage =
    info?.kind === 'image' &&
    ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'].includes(
      baseMime
    );
  const isPreviewPdf = baseMime === 'application/pdf';
  const isPreviewAudio = baseMime.startsWith('audio/');
  const isPreviewVideo = baseMime.startsWith('video/');

  const triggerDownload = () => {
    setLocalDownloads((prev) => prev + 1);
  };

  return (
    <div className="min-h-screen bg-slate-50/70">
      {/* Minimal 3-Zone Public Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-8 px-6 py-4">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            DropLink
          </button>

          <div className="hidden items-center gap-2 text-xs text-slate-500 sm:flex">
            <span className="font-mono">/s/{slug}</span>
          </div>

          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Manage Links
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8">
            <div className="h-6 w-56 animate-pulse rounded bg-slate-100" />
            <div className="mt-3 h-4 w-80 animate-pulse rounded bg-slate-100" />
            <div className="mt-8 h-52 w-full animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : notFoundError || !info ? (
          <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h1 className="mt-4 text-lg font-semibold text-slate-900">Link not found</h1>
            <p className="mt-1.5 text-sm text-slate-600">
              {notFoundError || 'This shared link does not exist or has been permanently removed.'}
            </p>
            <button
              type="button"
              onClick={onBackToDashboard}
              className="mt-6 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
            >
              Upload a New File
            </button>
          </div>
        ) : isUnavailable ? (
          <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600">
              <Clock className="h-5 w-5" />
            </div>
            <h1 className="mt-4 text-lg font-semibold text-slate-900">
              {info.status === 'expired' && 'This link has expired'}
              {info.status === 'revoked' && 'This link has been revoked'}
              {info.status === 'limit_reached' && 'Download limit reached'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              {info.status === 'expired' &&
                `Access to "${info.title}" closed on ${formatShortDate(info.expiresAt)}.`}
              {info.status === 'revoked' &&
                `The owner disabled public access to "${info.title}".`}
              {info.status === 'limit_reached' &&
                `"${info.title}" reached its maximum limit of ${info.maxDownloads} downloads.`}
            </p>
            <button
              type="button"
              onClick={onBackToDashboard}
              className="mt-6 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Return to Dashboard
            </button>
          </div>
        ) : isLocked ? (
          <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-7">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="mt-4 text-lg font-semibold text-slate-900">Password required</h1>
            <p className="mt-1 text-sm text-slate-600">
              Enter the password to access <span className="font-medium text-slate-900">{info.title}</span>.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>{getKindLabel(info.kind, info.mimeType)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatBytes(info.sizeBytes)}</span>
              {info.expiresAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatTimeRemaining(info.expiresAt)}</span>
                </>
              )}
            </div>

            <form onSubmit={handleUnlock} className="mt-6 space-y-4">
              {unlockError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {unlockError}
                </div>
              )}

              <div>
                <label htmlFor="share-password" className="block text-xs font-medium text-slate-700">
                  Access Password
                </label>
                <div className="relative mt-1.5">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="share-password"
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    autoFocus
                    placeholder="Enter password"
                    className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-10 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={unlocking}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {unlocking ? 'Verifying...' : 'Unlock File'}
              </button>
            </form>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white">
            {/* Header Strip */}
            <div className="flex flex-col gap-4 border-b border-slate-200 p-6 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
                    {info.kind === 'image' ? (
                      <ImageIcon className="h-4 w-4" />
                    ) : info.kind === 'url' ? (
                      <Globe className="h-4 w-4" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                  </div>
                  <h1 className="truncate text-lg font-semibold text-slate-900">{info.title}</h1>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                  <span>{getKindLabel(info.kind, info.mimeType)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatBytes(info.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {info.maxDownloads !== null
                      ? `${localDownloads} / ${info.maxDownloads} downloads`
                      : `${localDownloads} downloads`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {info.expiresAt
                      ? `Expires ${formatShortDate(info.expiresAt)} (${formatTimeRemaining(info.expiresAt)})`
                      : 'Never expires'}
                  </span>
                  {info.hasPassword && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-emerald-700">Unlocked</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(getShareUrl(info.slug), 'share')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedKey === 'share' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Link
                    </>
                  )}
                </button>

                {info.kind === 'url' && safeExternalUrl ? (
                  <a
                    href={safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={triggerDownload}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Destination
                  </a>
                ) : (
                  <a
                    href={downloadUrl}
                    download={info.fileName || undefined}
                    onClick={triggerDownload}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download File
                  </a>
                )}
              </div>
            </div>

            {/* Content / Preview Area */}
            <div className="p-6">
              {isPreviewImage && (
                <div className="space-y-4">
                  <div className="flex max-h-[540px] items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <img
                      src={contentUrl}
                      alt={info.title}
                      className="max-h-[510px] w-auto rounded object-contain"
                    />
                  </div>
                  {!info.hasPassword && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono break-all">{getDirectUrl(info.slug)}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(getDirectUrl(info.slug), 'direct')}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline whitespace-nowrap"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        {copiedKey === 'direct' ? 'Copied Direct URL' : 'Copy Direct Image URL'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {isPreviewPdf && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                  <iframe
                    src={contentUrl}
                    title={info.title}
                    className="h-[560px] w-full"
                  />
                </div>
              )}

              {isPreviewVideo && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-black">
                  <video src={contentUrl} controls className="max-h-[520px] w-full" />
                </div>
              )}

              {isPreviewAudio && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6">
                  <audio src={contentUrl} controls className="w-full" />
                </div>
              )}

              {(info.kind === 'text' || info.isCodePreviewable) && (
                <CodeViewer
                  content={unlockedText ?? ''}
                  fileName={info.fileName || `${info.slug}.txt`}
                  languageLabel={info.languageLabel}
                  sizeBytes={info.sizeBytes}
                  downloadUrl={downloadUrl}
                  onDownload={triggerDownload}
                />
              )}

              {info.kind === 'url' && safeExternalUrl && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5">
                  <p className="text-xs font-medium text-slate-500">Destination URL</p>
                  <p className="mt-1.5 font-mono text-sm text-blue-700 break-all">{safeExternalUrl}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <a
                      href={safeExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={triggerDownload}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Visit Website
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopy(safeExternalUrl, 'target')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === 'target' ? 'Copied URL' : 'Copy Destination'}
                    </button>
                  </div>
                </div>
              )}

              {info.kind === 'file' &&
                !info.isCodePreviewable &&
                !isPreviewPdf &&
                !isPreviewAudio &&
                !isPreviewVideo && (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50/70 px-6 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600">
                      <FileText className="h-6 w-6" />
                    </div>
                    <p className="mt-4 text-sm font-semibold text-slate-900">
                      {info.fileName || info.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {info.mimeType} · <span className="tabular-nums">{formatBytes(info.sizeBytes)}</span>
                    </p>
                    <a
                      href={downloadUrl}
                      download={info.fileName || undefined}
                      onClick={triggerDownload}
                      className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                    >
                      <Download className="h-4 w-4" />
                      Download File
                    </a>
                  </div>
                )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
