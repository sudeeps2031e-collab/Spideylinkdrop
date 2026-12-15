import type { LinkKind, LinkStatus } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Invalid date';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatTimeRemaining(expiresAt: string | null): string {
  if (!expiresAt) return 'No expiry';
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return 'Expired';

  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '< 1m left';
  if (minutes < 60) return `${minutes}m left`;

  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (hours < 24) {
    return remMinutes > 0 ? `${hours}h ${remMinutes}m left` : `${hours}h left`;
  }

  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  if (days < 30) {
    return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
  }

  return formatShortDate(expiresAt);
}

export function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getMinDateTimeLocalValue(): string {
  const future = new Date(Date.now() + 5 * 60_000);
  return toDateTimeLocalValue(future.toISOString());
}

export function computePresetExpirationIso(preset: string): string | null {
  const now = Date.now();
  switch (preset) {
    case '1h':
      return new Date(now + 60 * 60_000).toISOString();
    case '24h':
      return new Date(now + 24 * 60 * 60_000).toISOString();
    case '7d':
      return new Date(now + 7 * 24 * 60 * 60_000).toISOString();
    case '30d':
      return new Date(now + 30 * 24 * 60 * 60_000).toISOString();
    default:
      return null;
  }
}

export function getShareUrl(slug: string): string {
  return `${window.location.origin}/s/${slug}`;
}

export function getDirectUrl(slug: string): string {
  return `${window.location.origin}/f/${slug}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function generateRandomPassword(length = 12): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[values[i] % charset.length];
  }
  return out;
}

export function getStatusMeta(status: LinkStatus): { label: string; textClass: string } {
  switch (status) {
    case 'active':
      return { label: 'Active', textClass: 'text-emerald-700' };
    case 'expiring_soon':
      return { label: 'Expiring soon', textClass: 'text-amber-700' };
    case 'expired':
      return { label: 'Expired', textClass: 'text-red-700' };
    case 'limit_reached':
      return { label: 'Limit reached', textClass: 'text-red-700' };
    case 'revoked':
      return { label: 'Revoked', textClass: 'text-slate-500' };
  }
}

export function getKindLabel(kind: LinkKind, mimeType?: string): string {
  if (kind === 'image') {
    const sub = mimeType?.split('/')[1]?.toUpperCase();
    return sub && sub.length <= 5 ? sub : 'Photo';
  }
  if (kind === 'text') return 'Text';
  if (kind === 'url') return 'Link';
  if (mimeType) {
    if (mimeType.includes('pdf')) return 'PDF';
    if (mimeType.includes('zip') || mimeType.includes('compressed') || mimeType.includes('archive'))
      return 'Archive';
    if (mimeType.startsWith('video/')) return 'Video';
    if (mimeType.startsWith('audio/')) return 'Audio';
    if (mimeType.includes('spreadsheet') || mimeType.includes('csv') || mimeType.includes('excel'))
      return 'Sheet';
    if (mimeType.includes('word') || mimeType.includes('document')) return 'Doc';
  }
  return 'File';
}
