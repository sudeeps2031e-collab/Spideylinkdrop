import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Lock,
  QrCode,
  Search,
  Settings2,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type { LinkItem, LinkKind } from '../types';
import {
  copyToClipboard,
  formatBytes,
  formatShortDate,
  formatTimeRemaining,
  getKindLabel,
  getShareUrl,
  getStatusMeta,
} from '../utils/format';

interface LinksTableProps {
  links: LinkItem[];
  loading: boolean;
  kindFilter: 'all' | LinkKind;
  onCreateNew: () => void;
  onPreview: (link: LinkItem) => void;
  onEdit: (link: LinkItem) => void;
  onDelete: (slug: string) => Promise<void>;
  onOpenShare: (slug: string) => void;
  onShowQr: (link: LinkItem) => void;
}

type StatusFilter = 'all' | 'active' | 'protected' | 'inactive';
type SortKey = 'newest' | 'downloads' | 'expiring' | 'size';

export function LinksTable({
  links,
  loading,
  kindFilter,
  onCreateNew,
  onPreview,
  onEdit,
  onDelete,
  onOpenShare,
  onShowQr,
}: LinksTableProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = links.filter((link) => {
      if (kindFilter !== 'all' && link.kind !== kindFilter) return false;

      if (statusFilter === 'active') {
        if (link.status !== 'active' && link.status !== 'expiring_soon') return false;
      } else if (statusFilter === 'protected') {
        if (!link.hasPassword) return false;
      } else if (statusFilter === 'inactive') {
        if (link.status === 'active' || link.status === 'expiring_soon') return false;
      }

      if (q) {
        const hay = `${link.title} ${link.slug} ${link.fileName ?? ''} ${link.mimeType} ${link.targetUrl ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'downloads':
          return b.downloadCount - a.downloadCount;
        case 'size':
          return b.sizeBytes - a.sizeBytes;
        case 'expiring': {
          const aTime = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
          const bTime = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
          return aTime - bTime;
        }
        case 'newest':
        default:
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });
    return sorted;
  }, [links, kindFilter, statusFilter, search, sortBy]);

  const handleCopy = async (slug: string) => {
    const ok = await copyToClipboard(getShareUrl(slug));
    if (ok) {
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug((prev) => (prev === slug ? null : prev)), 1600);
    }
  };

  const handleConfirmDelete = async (slug: string) => {
    setDeletingSlug(slug);
    try {
      await onDelete(slug);
    } finally {
      setDeletingSlug(null);
      setConfirmDeleteSlug(null);
    }
  };

  const renderKindIcon = (kind: LinkKind) => {
    switch (kind) {
      case 'image':
        return <ImageIcon className="h-4 w-4 text-slate-500" />;
      case 'text':
        return <FileText className="h-4 w-4 text-slate-500" />;
      case 'url':
        return <Globe className="h-4 w-4 text-slate-500" />;
      default:
        return <FileText className="h-4 w-4 text-slate-500" />;
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['protected', 'Protected'],
                ['inactive', 'Expired / Revoked'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search file, title, or alias..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            />
          </div>

          <select
            aria-label="Sort links"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
          >
            <option value="newest">Newest first</option>
            <option value="downloads">Most downloaded</option>
            <option value="expiring">Expiring soonest</option>
            <option value="size">Largest files</option>
          </select>
        </div>
      </div>

      {/* Table Content */}
      {loading ? (
        <div className="divide-y divide-slate-100">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="flex items-center gap-3">
                <div className="h-8 w-8 animate-pulse rounded-md bg-slate-100" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-44 animate-pulse rounded bg-slate-100" />
                  <div className="h-2.5 w-28 animate-pulse rounded bg-slate-100" />
                </div>
              </div>
              <div className="h-3.5 w-24 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-20 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : filteredLinks.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
            <Upload className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-sm font-semibold text-slate-900">
            {links.length === 0 ? 'No links created yet' : 'No matching links'}
          </h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
            {links.length === 0
              ? 'Upload any file, photo, text snippet, or URL to generate an instant public link with optional password and expiration date.'
              : 'Try adjusting your search query or switching the active status filter.'}
          </p>
          {links.length === 0 && (
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Create First Link
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 pl-5 pr-3">Item</th>
                <th className="px-3 py-2.5">Public Link</th>
                <th className="px-3 py-2.5">Access</th>
                <th className="px-3 py-2.5">Expires</th>
                <th className="px-3 py-2.5 text-right">Downloads</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredLinks.map((link) => {
                const statusMeta = getStatusMeta(link.status);
                const isConfirmingDelete = confirmDeleteSlug === link.slug;

                return (
                  <tr
                    key={link.id}
                    className="group transition-colors hover:bg-slate-50/80"
                  >
                    {/* Item & Metadata */}
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onPreview(link)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 transition-colors hover:border-blue-300 hover:bg-blue-50/60"
                          title="View file contents"
                        >
                          {link.isCodePreviewable && link.kind === 'file' ? (
                            <Code2 className="h-4 w-4 text-slate-600" />
                          ) : (
                            renderKindIcon(link.kind)
                          )}
                        </button>
                        <div className="min-w-0 max-w-[240px]">
                          <button
                            type="button"
                            onClick={() => onPreview(link)}
                            className="block max-w-full truncate text-left text-sm font-medium text-slate-900 hover:text-blue-700 hover:underline"
                            title={`View ${link.title}`}
                          >
                            {link.title}
                          </button>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span>{link.languageLabel || getKindLabel(link.kind, link.mimeType)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatBytes(link.sizeBytes)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{link.viewCount} views</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Public Link */}
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenShare(link.slug)}
                          className="max-w-[160px] truncate font-mono text-xs font-medium text-blue-700 hover:underline"
                          title={getShareUrl(link.slug)}
                        >
                          /s/{link.slug}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(link.slug)}
                          className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-800"
                          title="Copy public link"
                          aria-label={`Copy link for ${link.title}`}
                        >
                          {copiedSlug === link.slug ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>

                    {/* Access / Password */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      {link.hasPassword ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                          <Lock className="h-3.5 w-3.5 text-slate-500" />
                          Password
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <Unlock className="h-3.5 w-3.5 text-slate-400" />
                          Public
                        </span>
                      )}
                    </td>

                    {/* Expiration */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="tabular-nums text-slate-800">
                        {formatTimeRemaining(link.expiresAt)}
                      </div>
                      {link.expiresAt && (
                        <div className="text-[11px] tabular-nums text-slate-400">
                          {formatShortDate(link.expiresAt)}
                        </div>
                      )}
                    </td>

                    {/* Downloads */}
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {link.maxDownloads !== null
                        ? `${link.downloadCount} / ${link.maxDownloads}`
                        : link.downloadCount}
                    </td>

                    {/* Status (clean unboxed text with semantic color + explicit label) */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className={`font-medium ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </span>
                    </td>

                    {/* Actions */}
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(link.slug)}
                            disabled={deletingSlug === link.slug}
                            className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {deletingSlug === link.slug ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSlug(null)}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onPreview(link)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            title={
                              link.isCodePreviewable
                                ? 'View & copy code'
                                : 'Preview file'
                            }
                          >
                            <Eye className="h-3 w-3" />
                            {link.isCodePreviewable ? 'View Code' : 'View'}
                          </button>
                          {link.kind !== 'url' && (
                            <a
                              href={`/api/links/${encodeURIComponent(link.slug)}/download`}
                              download={link.fileName || undefined}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                              title="Download file"
                              aria-label={`Download ${link.title}`}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onShowQr(link)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            title="Share & QR code"
                            aria-label={`QR code for ${link.title}`}
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenShare(link.slug)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            title="Open public page"
                            aria-label={`Open public page for ${link.title}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(link)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            title="Edit expiration, password, or limits"
                            aria-label={`Edit settings for ${link.title}`}
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSlug(link.slug)}
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                            title="Delete link and file"
                            aria-label={`Delete ${link.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
