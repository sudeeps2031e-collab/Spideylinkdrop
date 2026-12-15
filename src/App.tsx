import { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Link2,
  Menu,
  Plus,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import { deleteLink, fetchLinks, updateLink } from './api/client';
import { EditLinkModal } from './components/EditLinkModal';
import { FilePreviewModal } from './components/FilePreviewModal';
import { LinksTable } from './components/LinksTable';
import { PublicSharePage } from './components/PublicSharePage';
import { QrCodeModal } from './components/QrCodeModal';
import { UploadComposer } from './components/UploadComposer';
import type { DashboardStats, LinkItem, LinkKind, UpdateLinkPayload } from './types';
import { formatBytes } from './utils/format';

type NavSection = 'upload' | 'all' | 'file' | 'image' | 'text' | 'url';

function getShareSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/s\/([a-zA-Z0-9_-]+)\/?$/);
  return match ? match[1] : null;
}

const EMPTY_STATS: DashboardStats = {
  totalLinks: 0,
  activeLinks: 0,
  protectedLinks: 0,
  expiredOrRevoked: 0,
  totalDownloads: 0,
  totalViews: 0,
  totalStorageBytes: 0,
};

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [section, setSection] = useState<NavSection>('upload');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [links, setLinks] = useState<LinkItem[]>([]);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingLink, setEditingLink] = useState<LinkItem | null>(null);
  const [qrLink, setQrLink] = useState<LinkItem | null>(null);
  const [previewLink, setPreviewLink] = useState<LinkItem | null>(null);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadDashboardData = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await fetchLinks();
      setLinks(data.links);
      setStats(data.stats);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load links.');
    } finally {
      setLoading(false);
    }
  }, []);

  const shareSlug = getShareSlugFromPath(pathname);

  useEffect(() => {
    if (!shareSlug) {
      loadDashboardData();
    }
  }, [shareSlug, loadDashboardData]);

  const handleCreated = async () => {
    await loadDashboardData();
  };

  const handleSaveEdit = async (slug: string, payload: UpdateLinkPayload) => {
    await updateLink(slug, payload);
    await loadDashboardData();
  };

  const handleDelete = async (slug: string) => {
    await deleteLink(slug);
    await loadDashboardData();
  };

  if (shareSlug) {
    return (
      <PublicSharePage
        slug={shareSlug}
        onBackToDashboard={() => {
          navigate('/');
          setSection('all');
        }}
      />
    );
  }

  const navItems: {
    id: NavSection;
    label: string;
    icon: typeof UploadCloud;
    count?: number;
  }[] = [
    { id: 'upload', label: 'Upload & Create', icon: UploadCloud },
    { id: 'all', label: 'All Links', icon: Link2, count: links.length },
    {
      id: 'file',
      label: 'Files & Docs',
      icon: FolderOpen,
      count: links.filter((l) => l.kind === 'file').length,
    },
    {
      id: 'image',
      label: 'Photos & Media',
      icon: ImageIcon,
      count: links.filter((l) => l.kind === 'image').length,
    },
    {
      id: 'text',
      label: 'Text & Notes',
      icon: FileText,
      count: links.filter((l) => l.kind === 'text').length,
    },
    {
      id: 'url',
      label: 'Web Links',
      icon: Globe,
      count: links.filter((l) => l.kind === 'url').length,
    },
  ];

  const sectionLabelMap: Record<NavSection, string> = {
    upload: 'Upload & Create',
    all: 'All Active Links',
    file: 'Files & Documents',
    image: 'Photos & Media',
    text: 'Text & Code Snippets',
    url: 'Web Links',
  };

  const tableKindFilter: 'all' | LinkKind =
    section === 'upload' || section === 'all' ? 'all' : section;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-slate-50/80">
      <div>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={() => {
              setSection('upload');
              setMobileMenuOpen(false);
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            DropLink
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-0.5 p-3" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/90'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {typeof item.count === 'number' && (
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Quiet Storage Footer Summary */}
      <div className="border-t border-slate-200 p-4">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-medium text-slate-600">Hosted Storage</span>
          <span className="font-mono font-medium tabular-nums text-slate-900">
            {formatBytes(stats.totalStorageBytes)}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
          {stats.activeLinks} active · {stats.protectedLinks} password protected
        </p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-white text-slate-900">
      {/* Desktop 248px Sidebar */}
      <aside className="hidden w-[248px] shrink-0 border-r border-slate-200 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="fixed inset-0 bg-slate-900/35" />
          <aside
            className="relative z-10 w-[260px] max-w-[82vw] border-r border-slate-200 bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* SaaS Top Bar: Contextual Breadcrumb Left, Single Primary CTA Right */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 py-3.5 backdrop-blur-xs">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="text-slate-400 whitespace-nowrap">Workspace</span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900">
                {sectionLabelMap[section]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => loadDashboardData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
              title="Refresh links and download counts"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {section !== 'upload' && (
              <button
                type="button"
                onClick={() => setSection('upload')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                New Upload
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1160px] flex-1 space-y-6 px-6 py-7">
          {/* Page Heading + Flat KPI Summary Strip */}
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                {section === 'upload'
                  ? 'Instant Public Links for Anything You Share'
                  : sectionLabelMap[section]}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {section === 'upload'
                  ? 'Upload files, photos, text snippets, or links to generate public URLs with custom expiration dates and password protection.'
                  : 'Monitor active URLs, adjust expiration dates or passwords, and revoke access in real time.'}
              </p>
            </div>

            {/* Flat single-elevation KPI strip with hairline dividers */}
            <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500">Active Links</p>
                <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {stats.activeLinks}
                </p>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500">Total Downloads</p>
                <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {stats.totalDownloads}
                </p>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500">Password Protected</p>
                <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {stats.protectedLinks}
                </p>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500">Storage Used</p>
                <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {formatBytes(stats.totalStorageBytes)}
                </p>
              </div>
            </div>
          </div>

          {loadError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {loadError}
            </div>
          )}

          {/* Upload Studio when in 'upload' section */}
          {section === 'upload' && (
            <UploadComposer
              onCreated={handleCreated}
              onOpenShare={(slug) => navigate(`/s/${slug}`)}
              onShowQr={(link) => setQrLink(link)}
            />
          )}

          {/* Active Links Management Dashboard */}
          <section aria-label="Links management dashboard" className="space-y-3">
            {section === 'upload' && (
              <div className="flex items-center justify-between pt-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Recent & Active Links
                </h2>
                <button
                  type="button"
                  onClick={() => setSection('all')}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  View Full Dashboard
                </button>
              </div>
            )}

            <LinksTable
              links={links}
              loading={loading}
              kindFilter={tableKindFilter}
              onCreateNew={() => setSection('upload')}
              onPreview={(link) => setPreviewLink(link)}
              onEdit={(link) => setEditingLink(link)}
              onDelete={handleDelete}
              onOpenShare={(slug) => navigate(`/s/${slug}`)}
              onShowQr={(link) => setQrLink(link)}
            />
          </section>
        </main>
      </div>

      {/* Modals */}
      {previewLink && (
        <FilePreviewModal
          link={previewLink}
          onClose={() => setPreviewLink(null)}
          onOpenShare={(slug) => navigate(`/s/${slug}`)}
        />
      )}

      {editingLink && (
        <EditLinkModal
          link={editingLink}
          onClose={() => setEditingLink(null)}
          onSave={handleSaveEdit}
        />
      )}

      {qrLink && (
        <QrCodeModal
          link={qrLink}
          onClose={() => setQrLink(null)}
          onOpenShare={(slug) => navigate(`/s/${slug}`)}
        />
      )}
    </div>
  );
}
