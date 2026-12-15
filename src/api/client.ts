import type {
  DashboardFilePreview,
  LinkItem,
  LinksListResponse,
  PublicShareInfo,
  UnlockResponse,
  UpdateLinkPayload,
} from '../types';

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchLinks(): Promise<LinksListResponse> {
  const res = await fetch('/api/links', { cache: 'no-store' });
  return parseJsonResponse<LinksListResponse>(res);
}

export interface UploadOptions {
  title?: string;
  customSlug?: string;
  password?: string;
  expiresAt?: string | null;
  maxDownloads?: number | null;
}

export function uploadFileWithProgress(
  file: File,
  options: UploadOptions,
  onProgress?: (percent: number) => void
): Promise<LinkItem> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);
    if (options.title) formData.append('title', options.title);
    if (options.customSlug) formData.append('customSlug', options.customSlug);
    if (options.password) formData.append('password', options.password);
    if (options.expiresAt) formData.append('expiresAt', options.expiresAt);
    if (options.maxDownloads !== null && options.maxDownloads !== undefined) {
      formData.append('maxDownloads', String(options.maxDownloads));
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/links/upload');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          link?: LinkItem;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.link) {
          resolve(parsed.link);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Unexpected response from server during upload.'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file.'));
    };

    xhr.send(formData);
  });
}

export async function createTextLink(payload: {
  title?: string;
  content: string;
  language: string;
  customSlug?: string;
  password?: string;
  expiresAt?: string | null;
  maxDownloads?: number | null;
}): Promise<LinkItem> {
  const res = await fetch('/api/links/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ link: LinkItem }>(res);
  return data.link;
}

export async function createUrlLink(payload: {
  title?: string;
  targetUrl: string;
  customSlug?: string;
  password?: string;
  expiresAt?: string | null;
  maxDownloads?: number | null;
}): Promise<LinkItem> {
  const res = await fetch('/api/links/url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ link: LinkItem }>(res);
  return data.link;
}

export async function updateLink(slug: string, payload: UpdateLinkPayload): Promise<LinkItem> {
  const res = await fetch(`/api/links/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ link: LinkItem }>(res);
  return data.link;
}

export async function deleteLink(slug: string): Promise<void> {
  const res = await fetch(`/api/links/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse<{ deleted: boolean }>(res);
}

export async function fetchDashboardPreview(slug: string): Promise<DashboardFilePreview> {
  const res = await fetch(`/api/links/${encodeURIComponent(slug)}/preview`, {
    cache: 'no-store',
  });
  return parseJsonResponse<DashboardFilePreview>(res);
}

export async function fetchPublicShare(slug: string): Promise<PublicShareInfo> {
  const res = await fetch(`/api/shares/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
  });
  return parseJsonResponse<PublicShareInfo>(res);
}

export async function unlockPublicShare(slug: string, password: string): Promise<UnlockResponse> {
  const res = await fetch(`/api/shares/${encodeURIComponent(slug)}/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonResponse<UnlockResponse>(res);
}
