import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  QrCode,
  RefreshCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { createTextLink, createUrlLink, uploadFileWithProgress } from '../api/client';
import type { LinkItem } from '../types';
import {
  computePresetExpirationIso,
  copyToClipboard,
  formatBytes,
  formatShortDate,
  generateRandomPassword,
  getDirectUrl,
  getMinDateTimeLocalValue,
  getShareUrl,
} from '../utils/format';

interface UploadComposerProps {
  onCreated: (links: LinkItem[]) => void;
  onOpenShare: (slug: string) => void;
  onShowQr: (link: LinkItem) => void;
}

type ComposerMode = 'files' | 'text' | 'url';
type ExpiryPreset = 'never' | '1h' | '24h' | '7d' | '30d' | 'custom';

interface QueuedFile {
  id: string;
  file: File;
  previewUrl: string | null;
  progress: number;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

export function UploadComposer({ onCreated, onOpenShare, onShowQr }: UploadComposerProps) {
  const [mode, setMode] = useState<ComposerMode>('files');

  // Files state
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Text state
  const [textTitle, setTextTitle] = useState('');
  const [textContent, setTextContent] = useState('');
  const [textLanguage, setTextLanguage] = useState<'plain' | 'markdown' | 'json' | 'code'>('plain');

  // URL state
  const [urlTitle, setUrlTitle] = useState('');
  const [targetUrl, setTargetUrl] = useState('');

  // Shared link controls
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>('7d');
  const [customExpiry, setCustomExpiry] = useState('');
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [maxDownloads, setMaxDownloads] = useState('');
  const [customSlug, setCustomSlug] = useState('');

  // Submission & results
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdLinks, setCreatedLinks] = useState<LinkItem[]>([]);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      queuedFiles.forEach((qf) => {
        if (qf.previewUrl) URL.revokeObjectURL(qf.previewUrl);
      });
    };
  }, []);

  // Support Ctrl+V / Cmd+V image paste when in files mode
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (mode !== 'files') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        addFilesToQueue(pastedFiles);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [mode]);

  const addFilesToQueue = (files: File[]) => {
    setError(null);
    const additions: QueuedFile[] = files.map((file) => ({
      id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      progress: 0,
      status: 'queued',
    }));
    setQueuedFiles((prev) => [...prev, ...additions]);
  };

  const removeQueuedFile = (id: string) => {
    setQueuedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      addFilesToQueue(files);
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      addFilesToQueue(files);
    }
    e.target.value = '';
  };

  const resolveExpirationIso = (): { ok: true; value: string | null } | { ok: false; error: string } => {
    if (expiryPreset === 'never') return { ok: true, value: null };
    if (expiryPreset === 'custom') {
      if (!customExpiry) {
        return { ok: false, error: 'Please select a custom expiration date and time.' };
      }
      const d = new Date(customExpiry);
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
        return { ok: false, error: 'Expiration date must be in the future.' };
      }
      return { ok: true, value: d.toISOString() };
    }
    return { ok: true, value: computePresetExpirationIso(expiryPreset) };
  };

  const resolveMaxDownloads = (): { ok: true; value: number | null } | { ok: false; error: string } => {
    if (!maxDownloads.trim()) return { ok: true, value: null };
    const n = Number(maxDownloads);
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000) {
      return { ok: false, error: 'Max downloads must be a whole number of at least 1.' };
    }
    return { ok: true, value: n };
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const exp = resolveExpirationIso();
    if (!exp.ok) {
      setError(exp.error);
      return;
    }

    const maxDl = resolveMaxDownloads();
    if (!maxDl.ok) {
      setError(maxDl.error);
      return;
    }

    if (usePassword && !password.trim()) {
      setError('Enter a password or turn off password protection.');
      return;
    }

    const activePassword = usePassword ? password : '';
    const trimmedSlug = customSlug.trim();

    if (mode === 'files') {
      if (queuedFiles.length === 0) {
        setError('Drop or select at least one file or photo to upload.');
        return;
      }
      if (queuedFiles.length > 1 && trimmedSlug) {
        setError('Custom link alias can only be used when uploading a single file.');
        return;
      }

      setSubmitting(true);
      const uploaded: LinkItem[] = [];
      let hadError = false;

      for (const item of queuedFiles) {
        if (item.status === 'done') continue;
        setQueuedFiles((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 0 } : q))
        );
        try {
          const link = await uploadFileWithProgress(
            item.file,
            {
              customSlug: queuedFiles.length === 1 ? trimmedSlug : undefined,
              password: activePassword,
              expiresAt: exp.value,
              maxDownloads: maxDl.value,
            },
            (pct) => {
              setQueuedFiles((prev) =>
                prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
              );
            }
          );
          uploaded.push(link);
          setQueuedFiles((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
          );
        } catch (err) {
          hadError = true;
          const msg = err instanceof Error ? err.message : 'Upload failed';
          setQueuedFiles((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
          );
          setError(msg);
        }
      }

      setSubmitting(false);
      if (uploaded.length > 0) {
        setCreatedLinks(uploaded);
        onCreated(uploaded);
        if (!hadError) {
          queuedFiles.forEach((qf) => {
            if (qf.previewUrl) URL.revokeObjectURL(qf.previewUrl);
          });
          setQueuedFiles([]);
          setCustomSlug('');
        }
      }
      return;
    }

    if (mode === 'text') {
      if (!textContent.trim()) {
        setError('Enter the text, note, or code snippet you want to share.');
        return;
      }
      setSubmitting(true);
      try {
        const link = await createTextLink({
          title: textTitle.trim() || undefined,
          content: textContent,
          language: textLanguage,
          customSlug: trimmedSlug || undefined,
          password: activePassword || undefined,
          expiresAt: exp.value,
          maxDownloads: maxDl.value,
        });
        setCreatedLinks([link]);
        onCreated([link]);
        setTextTitle('');
        setTextContent('');
        setCustomSlug('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create text link.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'url') {
      if (!targetUrl.trim()) {
        setError('Enter a destination URL starting with https:// or http://.');
        return;
      }
      setSubmitting(true);
      try {
        const link = await createUrlLink({
          title: urlTitle.trim() || undefined,
          targetUrl: targetUrl.trim(),
          customSlug: trimmedSlug || undefined,
          password: activePassword || undefined,
          expiresAt: exp.value,
          maxDownloads: maxDl.value,
        });
        setCreatedLinks([link]);
        onCreated([link]);
        setUrlTitle('');
        setTargetUrl('');
        setCustomSlug('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create short link.');
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedSlug(key);
      setTimeout(() => setCopiedSlug((prev) => (prev === key ? null : prev)), 1800);
    }
  };

  return (
    <div className="space-y-6">
      {/* Instant Generated Links Banner */}
      {createdLinks.length > 0 && (
        <section
          aria-label="Generated public links"
          className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-200/70">
            <div>
              <h2 className="text-sm font-semibold text-emerald-950">
                {createdLinks.length === 1
                  ? 'Public link ready to share'
                  : `${createdLinks.length} public links ready to share`}
              </h2>
              <p className="text-xs text-emerald-800/80">
                Anyone with the URL below can access this upload according to your rules.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedLinks([])}
              className="text-xs font-medium text-emerald-800 hover:text-emerald-950 underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>

          <div className="mt-3 divide-y divide-emerald-200/60">
            {createdLinks.map((link) => {
              const shareUrl = getShareUrl(link.slug);
              const directUrl = getDirectUrl(link.slug);
              return (
                <div
                  key={link.id}
                  className="flex flex-col gap-3 py-3 first:pt-1 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                      <span className="truncate">{link.title}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      <span className="font-mono text-blue-700 break-all">{shareUrl}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatBytes(link.sizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {link.expiresAt
                          ? `Expires ${formatShortDate(link.expiresAt)}`
                          : 'No expiry'}
                      </span>
                      {link.hasPassword && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                            <Lock className="h-3 w-3" />
                            Password protected
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(shareUrl, `share-${link.slug}`)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      {copiedSlug === `share-${link.slug}` ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied URL
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Link
                        </>
                      )}
                    </button>

                    {!link.hasPassword && (
                      <button
                        type="button"
                        onClick={() => handleCopy(directUrl, `direct-${link.slug}`)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                      >
                        {copiedSlug === `direct-${link.slug}` ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Copied Raw
                          </>
                        ) : (
                          <>
                            <Link2 className="h-3.5 w-3.5" />
                            Copy Direct
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onShowQr(link)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      QR
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenShare(link.slug)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Composer Card */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white"
      >
        {/* Top segmented mode selector */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('files');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'files'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" />
              Files & Photos
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'text'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Text & Code
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('url');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'url'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Web Link
            </button>
          </div>

          <p className="text-xs text-slate-500">
            {mode === 'files' && 'Any file or photo up to 50 MB · Drag, browse, or paste image'}
            {mode === 'text' && 'Share notes, configs, markdown, or JSON up to 2 MB'}
            {mode === 'url' && 'Wrap any URL with a password, expiration date, or click limit'}
          </p>
        </div>

        {/* 2-column balanced workspace: Left content input, Right access & expiry rules */}
        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left 7 columns: Upload / Content Input */}
          <div className="p-6 lg:col-span-7">
            {mode === 'files' && (
              <div className="space-y-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex min-h-[240px] flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                    isDragging
                      ? 'border-blue-500 bg-blue-50/60'
                      : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    onChange={handleFileInput}
                    className="hidden"
                  />
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700">
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <p className="mt-4 text-sm font-semibold text-slate-900">
                    Drop any file or photo here, or click to browse
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    PDFs, photos, archives, documents, audio, video, code — up to 50 MB each
                  </p>
                </div>

                {queuedFiles.length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {queuedFiles.map((qf) => (
                      <div key={qf.id} className="flex items-center gap-3 px-3.5 py-2.5">
                        {qf.previewUrl ? (
                          <img
                            src={qf.previewUrl}
                            alt={qf.file.name}
                            className="h-10 w-10 shrink-0 rounded-md border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
                            {qf.file.type.startsWith('image/') ? (
                              <ImageIcon className="h-4 w-4" />
                            ) : (
                              <FileText className="h-4 w-4" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium text-slate-900">
                              {qf.file.name}
                            </p>
                            <span className="shrink-0 text-xs tabular-nums text-slate-500">
                              {formatBytes(qf.file.size)}
                            </span>
                          </div>
                          {qf.status === 'uploading' && (
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full bg-blue-600 transition-all duration-150"
                                style={{ width: `${qf.progress}%` }}
                              />
                            </div>
                          )}
                          {qf.status === 'error' && qf.error && (
                            <p className="mt-0.5 text-xs text-red-600">{qf.error}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => removeQueuedFile(qf.id)}
                          disabled={submitting}
                          className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600 disabled:opacity-40"
                          aria-label={`Remove ${qf.file.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {mode === 'text' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="text-title" className="block text-xs font-medium text-slate-700">
                      Title
                    </label>
                    <input
                      id="text-title"
                      type="text"
                      value={textTitle}
                      onChange={(e) => setTextTitle(e.target.value)}
                      placeholder="e.g., Release Notes or API Config"
                      maxLength={140}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="text-lang" className="block text-xs font-medium text-slate-700">
                      Format
                    </label>
                    <select
                      id="text-lang"
                      value={textLanguage}
                      onChange={(e) =>
                        setTextLanguage(
                          e.target.value as 'plain' | 'markdown' | 'json' | 'code'
                        )
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                    >
                      <option value="plain">Plain Text (.txt)</option>
                      <option value="markdown">Markdown (.md)</option>
                      <option value="json">JSON (.json)</option>
                      <option value="code">Code Snippet (.txt)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="text-body" className="text-xs font-medium text-slate-700">
                      Content
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {formatBytes(new Blob([textContent]).size)}
                    </span>
                  </div>
                  <textarea
                    id="text-body"
                    rows={10}
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder="Paste any text, notes, logs, JSON, or code snippet to generate an instant public link..."
                    className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              </div>
            )}

            {mode === 'url' && (
              <div className="space-y-4">
                <div>
                  <label htmlFor="target-url" className="block text-xs font-medium text-slate-700">
                    Destination URL
                  </label>
                  <input
                    id="target-url"
                    type="url"
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder="https://example.com/resource"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>

                <div>
                  <label htmlFor="url-title" className="block text-xs font-medium text-slate-700">
                    Link Title (optional)
                  </label>
                  <input
                    id="url-title"
                    type="text"
                    value={urlTitle}
                    onChange={(e) => setUrlTitle(e.target.value)}
                    placeholder="e.g., Q4 Pitch Deck Link"
                    maxLength={140}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>

                <p className="text-xs leading-relaxed text-slate-500">
                  Creates a managed public link that tracks visits, enforces expiration dates, and
                  optionally requires a password before revealing or opening the destination URL.
                </p>
              </div>
            )}
          </div>

          {/* Right 5 columns: Expiration, Password Protection, Alias & Limits */}
          <div className="flex flex-col justify-between bg-slate-50/40 p-6 lg:col-span-5">
            <div className="space-y-5">
              {/* Expiration Date */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Calendar className="h-3.5 w-3.5 text-slate-500" />
                    Expiration Date
                  </label>
                  <span className="text-[11px] text-slate-500">
                    {expiryPreset === 'never'
                      ? 'Active indefinitely'
                      : expiryPreset === 'custom'
                        ? 'Exact date & time'
                        : 'Auto-expires'}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['never', 'Never'],
                      ['1h', '1 Hour'],
                      ['24h', '24 Hours'],
                      ['7d', '7 Days'],
                      ['30d', '30 Days'],
                      ['custom', 'Custom Date'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setExpiryPreset(val)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        expiryPreset === val
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {expiryPreset === 'custom' && (
                  <div className="mt-2.5">
                    <input
                      type="datetime-local"
                      value={customExpiry}
                      min={getMinDateTimeLocalValue()}
                      onChange={(e) => setCustomExpiry(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>
                )}
              </div>

              {/* Password Protection */}
              <div className="border-t border-slate-200/80 pt-4">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="toggle-password"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800"
                  >
                    <Lock className="h-3.5 w-3.5 text-slate-500" />
                    Password Protection
                  </label>
                  <button
                    id="toggle-password"
                    type="button"
                    role="switch"
                    aria-checked={usePassword}
                    onClick={() => setUsePassword((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      usePassword ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                        usePassword ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {usePassword && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <div className="relative flex-1">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Set download password"
                        maxLength={128}
                        className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPassword(generateRandomPassword(12));
                        setShowPassword(true);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Generate
                    </button>
                  </div>
                )}
              </div>

              {/* Optional Custom Alias & Max Downloads */}
              <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="custom-slug" className="block text-xs font-medium text-slate-700">
                    Custom Alias
                  </label>
                  <div className="mt-1.5 flex items-center rounded-lg border border-slate-200 bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/15">
                    <span className="pl-2.5 font-mono text-xs text-slate-400">/s/</span>
                    <input
                      id="custom-slug"
                      type="text"
                      value={customSlug}
                      onChange={(e) => setCustomSlug(e.target.value)}
                      placeholder="auto"
                      disabled={mode === 'files' && queuedFiles.length > 1}
                      maxLength={48}
                      className="w-full rounded-r-lg bg-transparent py-2 pr-2.5 pl-0.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="max-downloads" className="block text-xs font-medium text-slate-700">
                    Max Downloads
                  </label>
                  <input
                    id="max-downloads"
                    type="number"
                    min={1}
                    max={1000000}
                    value={maxDownloads}
                    onChange={(e) => setMaxDownloads(e.target.value)}
                    placeholder="Unlimited"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-3 border-t border-slate-200/80 pt-5">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                <Link2 className="h-4 w-4" />
                {submitting
                  ? 'Generating Public Link...'
                  : mode === 'files' && queuedFiles.length > 1
                    ? `Upload & Generate ${queuedFiles.length} Links`
                    : 'Generate Public Link'}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
