import type {
  DashboardFilePreview,
  LinkItem,
  LinksListResponse,
  PublicShareInfo,
  UnlockResponse,
  UpdateLinkPayload,
} from '../types';
import {
  localCreateText,
  localCreateUrl,
  localDeleteLink,
  localFetchLinks,
  localFetchPreview,
  localFetchPublicShare,
  localGetBlobUrl,
  localUnlockPublicShare,
  localUpdateLink,
  localUploadFile,
} from './localFallback';

let useLocalFallback = false;

export function isUsingLocalFallback(): boolean {
  return useLocalFallback;
}

export async function resolveFallbackBlobUrl(slug: string): Promise<string | null> {
  if (!useLocalFallback) return null;
  return localGetBlobUrl(slug);
}

function isStaticHostMissingApi(status: number, contentType: string | null): boolean {
  const isJson = (contentType || '').toLowerCase().includes('application/json');
  if (isJson) return false;
  return status === 404 || status === 405 || status === 501;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    if (res.status === 413) {
      throw new Error('File is too large for this server (try a file under 4.5 MB).');
    }
    throw new Error(`Server returned an unexpected response (${res.status}).`);
  }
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
  if (useLocalFallback) return localFetchLinks();
  try {
    const res = await fetch('/api/links', { cache: 'no-store' });
    if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
      useLocalFallback = true;
      return localFetchLinks();
    }
    return await parseJsonResponse<LinksListResponse>(res);
  } catch (err) {
    if (err instanceof TypeError) {
      useLocalFallback = true;
      return localFetchLinks();
    }
    throw err;
  }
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
  if (useLocalFallback) {
    return localUploadFile(file, options, onProgress);
  }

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
      const contentType = xhr.getResponseHeader('content-type') || '';
      if (isStaticHostMissingApi(xhr.status, contentType)) {
        useLocalFallback = true;
        localUploadFile(file, options, onProgress).then(resolve).catch(reject);
        return;
      }

      if (xhr.status === 413) {
        reject(new Error('File is too large for this server (try under 4.5 MB on Vercel).'));
        return;
      }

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
        reject(new Error(`Server error during upload (HTTP ${xhr.status}).`));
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
  if (useLocalFallback) return localCreateText(payload);
  const res = await fetch('/api/links/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localCreateText(payload);
  }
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
  if (useLocalFallback) return localCreateUrl(payload);
  const res = await fetch('/api/links/url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localCreateUrl(payload);
  }
  const data = await parseJsonResponse<{ link: LinkItem }>(res);
  return data.link;
}

export async function updateLink(slug: string, payload: UpdateLinkPayload): Promise<LinkItem> {
  if (useLocalFallback) return localUpdateLink(slug, payload);
  const res = await fetch(`/api/links/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localUpdateLink(slug, payload);
  }
  const data = await parseJsonResponse<{ link: LinkItem }>(res);
  return data.link;
}

export async function deleteLink(slug: string): Promise<void> {
  if (useLocalFallback) return localDeleteLink(slug);
  const res = await fetch(`/api/links/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localDeleteLink(slug);
  }
  await parseJsonResponse<{ deleted: boolean }>(res);
}

export async function fetchDashboardPreview(slug: string): Promise<DashboardFilePreview> {
  if (useLocalFallback) return localFetchPreview(slug);
  const res = await fetch(`/api/links/${encodeURIComponent(slug)}/preview`, {
    cache: 'no-store',
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localFetchPreview(slug);
  }
  return parseJsonResponse<DashboardFilePreview>(res);
}

export async function fetchPublicShare(slug: string): Promise<PublicShareInfo> {
  if (useLocalFallback) return localFetchPublicShare(slug);
  const res = await fetch(`/api/shares/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localFetchPublicShare(slug);
  }
  return parseJsonResponse<PublicShareInfo>(res);
}

export async function unlockPublicShare(slug: string, password: string): Promise<UnlockResponse> {
  if (useLocalFallback) return localUnlockPublicShare(slug, password);
  const res = await fetch(`/api/shares/${encodeURIComponent(slug)}/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (isStaticHostMissingApi(res.status, res.headers.get('content-type'))) {
    useLocalFallback = true;
    return localUnlockPublicShare(slug, password);
  }
  return parseJsonResponse<UnlockResponse>(res);
}
