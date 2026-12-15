import type {
  DashboardFilePreview,
  DashboardStats,
  LinkItem,
  LinkKind,
  LinkStatus,
  LinksListResponse,
  PublicShareInfo,
  UnlockResponse,
  UpdateLinkPayload,
} from '../types';

interface LocalStoredRecord {
  id: string;
  slug: string;
  title: string;
  kind: LinkKind;
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  blob: Blob | null;
  textContent: string | null;
  textLanguage: string | null;
  targetUrl: string | null;
  passwordHash: string | null;
  passwordSalt: string | null;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  viewCount: number;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
}

const DB_NAME = 'droplink_local_store';
const STORE_NAME = 'links';
const DB_VERSION = 1;
const EXPIRING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

const CODE_EXTENSIONS: Record<string, string> = {
  txt: 'Plain Text',
  md: 'Markdown',
  json: 'JSON',
  js: 'JavaScript',
  jsx: 'JSX',
  ts: 'TypeScript',
  tsx: 'TSX',
  py: 'Python',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  xml: 'XML',
  svg: 'SVG',
  yaml: 'YAML',
  yml: 'YAML',
  sql: 'SQL',
  sh: 'Shell',
  java: 'Java',
  go: 'Go',
  rs: 'Rust',
  c: 'C',
  cpp: 'C++',
  cs: 'C#',
  php: 'PHP',
  rb: 'Ruby',
  csv: 'CSV',
  log: 'Log',
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slug' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local storage database.'));
  });
}

async function getAllRecords(): Promise<LocalStoredRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as LocalStoredRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function getRecord(slug: string): Promise<LocalStoredRecord | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(slug.toLowerCase());
    req.onsuccess = () => resolve(req.result as LocalStoredRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function putRecord(record: LocalStoredRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function removeRecord(slug: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(slug.toLowerCase());
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function hashLocalPassword(password: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSalt
    ? Uint8Array.from(existingSalt.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)))
    : crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { hash: hashHex, salt: saltHex };
}

function generateSlug(existing: Set<string>): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  for (let i = 0; i < 20; i++) {
    const bytes = crypto.getRandomValues(new Uint8Array(7));
    let s = '';
    for (let j = 0; j < 7; j++) s += alphabet[bytes[j] % alphabet.length];
    if (!existing.has(s)) return s;
  }
  return crypto.randomUUID().slice(0, 8);
}

function getExt(name: string | null): string {
  if (!name) return '';
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function detectCodePreviewable(rec: Pick<LocalStoredRecord, 'kind' | 'fileName' | 'mimeType' | 'sizeBytes'>): {
  isCode: boolean;
  label: string | null;
} {
  if (rec.kind === 'text') return { isCode: true, label: 'Plain Text' };
  if (rec.kind === 'url' || rec.sizeBytes > 2 * 1024 * 1024) return { isCode: false, label: null };
  const ext = getExt(rec.fileName);
  if (ext && CODE_EXTENSIONS[ext]) return { isCode: true, label: CODE_EXTENSIONS[ext] };
  if (rec.mimeType.startsWith('text/') || rec.mimeType.includes('json') || rec.mimeType.includes('javascript')) {
    return { isCode: true, label: 'Code / Text' };
  }
  return { isCode: false, label: null };
}

function computeStatus(rec: LocalStoredRecord): LinkStatus {
  if (rec.revoked) return 'revoked';
  if (rec.expiresAt && new Date(rec.expiresAt).getTime() <= Date.now()) return 'expired';
  if (rec.maxDownloads !== null && rec.downloadCount >= rec.maxDownloads) return 'limit_reached';
  if (rec.expiresAt && new Date(rec.expiresAt).getTime() - Date.now() <= EXPIRING_SOON_WINDOW_MS) {
    return 'expiring_soon';
  }
  return 'active';
}

function toDto(rec: LocalStoredRecord): LinkItem {
  const code = detectCodePreviewable(rec);
  return {
    id: rec.id,
    slug: rec.slug,
    title: rec.title,
    kind: rec.kind,
    fileName: rec.fileName,
    mimeType: rec.mimeType,
    sizeBytes: rec.sizeBytes,
    textLanguage: rec.textLanguage,
    targetUrl: rec.targetUrl,
    hasPassword: Boolean(rec.passwordHash),
    expiresAt: rec.expiresAt,
    maxDownloads: rec.maxDownloads,
    downloadCount: rec.downloadCount,
    viewCount: rec.viewCount,
    revoked: rec.revoked,
    status: computeStatus(rec),
    canInlinePreview:
      code.isCode ||
      rec.mimeType.startsWith('image/') ||
      rec.mimeType === 'application/pdf' ||
      rec.mimeType.startsWith('audio/') ||
      rec.mimeType.startsWith('video/'),
    isCodePreviewable: code.isCode,
    languageLabel: code.label,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

export async function localFetchLinks(): Promise<LinksListResponse> {
  const records = await getAllRecords();
  records.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const stats: DashboardStats = {
    totalLinks: records.length,
    activeLinks: 0,
    protectedLinks: 0,
    expiredOrRevoked: 0,
    totalDownloads: 0,
    totalViews: 0,
    totalStorageBytes: 0,
  };

  const links = records.map((rec) => {
    const dto = toDto(rec);
    if (dto.status === 'active' || dto.status === 'expiring_soon') stats.activeLinks += 1;
    else stats.expiredOrRevoked += 1;
    if (dto.hasPassword) stats.protectedLinks += 1;
    stats.totalDownloads += dto.downloadCount;
    stats.totalViews += dto.viewCount;
    stats.totalStorageBytes += dto.sizeBytes;
    return dto;
  });

  return { links, stats };
}

export async function localUploadFile(
  file: File,
  options: {
    title?: string;
    customSlug?: string;
    password?: string;
    expiresAt?: string | null;
    maxDownloads?: number | null;
  },
  onProgress?: (pct: number) => void
): Promise<LinkItem> {
  onProgress?.(25);
  const all = await getAllRecords();
  const existing = new Set(all.map((r) => r.slug));
  let slug = options.customSlug?.trim().toLowerCase() || '';
  if (slug) {
    if (!/^[a-z0-9][a-z0-9_-]{2,47}$/.test(slug)) {
      throw new Error('Custom alias must be 3–48 letters, numbers, hyphens, or underscores.');
    }
    if (existing.has(slug)) {
      throw new Error('That custom link alias is already taken.');
    }
  } else {
    slug = generateSlug(existing);
  }

  let passwordHash: string | null = null;
  let passwordSalt: string | null = null;
  if (options.password) {
    const h = await hashLocalPassword(options.password);
    passwordHash = h.hash;
    passwordSalt = h.salt;
  }

  const mimeType = file.type || 'application/octet-stream';
  const kind: LinkKind = mimeType.startsWith('image/') ? 'image' : 'file';
  const code = detectCodePreviewable({ kind, fileName: file.name, mimeType, sizeBytes: file.size });
  const textContent = code.isCode ? await file.text() : null;
  onProgress?.(75);

  const now = new Date().toISOString();
  const record: LocalStoredRecord = {
    id: crypto.randomUUID(),
    slug,
    title: (options.title?.trim() || file.name).slice(0, 140),
    kind,
    fileName: file.name,
    mimeType,
    sizeBytes: file.size,
    blob: file,
    textContent,
    textLanguage: null,
    targetUrl: null,
    passwordHash,
    passwordSalt,
    expiresAt: options.expiresAt || null,
    maxDownloads: options.maxDownloads ?? null,
    downloadCount: 0,
    viewCount: 0,
    revoked: false,
    createdAt: now,
    updatedAt: now,
  };

  await putRecord(record);
  onProgress?.(100);
  return toDto(record);
}

export async function localCreateText(payload: {
  title?: string;
  content: string;
  language: string;
  customSlug?: string;
  password?: string;
  expiresAt?: string | null;
  maxDownloads?: number | null;
}): Promise<LinkItem> {
  const all = await getAllRecords();
  const existing = new Set(all.map((r) => r.slug));
  const slug = payload.customSlug?.trim().toLowerCase() || generateSlug(existing);
  if (existing.has(slug)) throw new Error('That custom link alias is already taken.');

  let passwordHash: string | null = null;
  let passwordSalt: string | null = null;
  if (payload.password) {
    const h = await hashLocalPassword(payload.password);
    passwordHash = h.hash;
    passwordSalt = h.salt;
  }

  const extMap: Record<string, string> = { plain: 'txt', markdown: 'md', json: 'json', code: 'txt' };
  const title = payload.title?.trim() || `Text Snippet (${slug})`;
  const fileName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'snippet'}.${extMap[payload.language] || 'txt'}`;
  const blob = new Blob([payload.content], { type: 'text/plain;charset=utf-8' });
  const now = new Date().toISOString();

  const record: LocalStoredRecord = {
    id: crypto.randomUUID(),
    slug,
    title,
    kind: 'text',
    fileName,
    mimeType: 'text/plain; charset=utf-8',
    sizeBytes: blob.size,
    blob,
    textContent: payload.content,
    textLanguage: payload.language,
    targetUrl: null,
    passwordHash,
    passwordSalt,
    expiresAt: payload.expiresAt || null,
    maxDownloads: payload.maxDownloads ?? null,
    downloadCount: 0,
    viewCount: 0,
    revoked: false,
    createdAt: now,
    updatedAt: now,
  };

  await putRecord(record);
  return toDto(record);
}

export async function localCreateUrl(payload: {
  title?: string;
  targetUrl: string;
  customSlug?: string;
  password?: string;
  expiresAt?: string | null;
  maxDownloads?: number | null;
}): Promise<LinkItem> {
  const parsed = new URL(payload.targetUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }
  const all = await getAllRecords();
  const existing = new Set(all.map((r) => r.slug));
  const slug = payload.customSlug?.trim().toLowerCase() || generateSlug(existing);
  if (existing.has(slug)) throw new Error('That custom link alias is already taken.');

  let passwordHash: string | null = null;
  let passwordSalt: string | null = null;
  if (payload.password) {
    const h = await hashLocalPassword(payload.password);
    passwordHash = h.hash;
    passwordSalt = h.salt;
  }

  const now = new Date().toISOString();
  const record: LocalStoredRecord = {
    id: crypto.randomUUID(),
    slug,
    title: payload.title?.trim() || parsed.hostname,
    kind: 'url',
    fileName: null,
    mimeType: 'text/uri-list',
    sizeBytes: new Blob([parsed.toString()]).size,
    blob: null,
    textContent: null,
    textLanguage: null,
    targetUrl: parsed.toString(),
    passwordHash,
    passwordSalt,
    expiresAt: payload.expiresAt || null,
    maxDownloads: payload.maxDownloads ?? null,
    downloadCount: 0,
    viewCount: 0,
    revoked: false,
    createdAt: now,
    updatedAt: now,
  };

  await putRecord(record);
  return toDto(record);
}

export async function localUpdateLink(slug: string, payload: UpdateLinkPayload): Promise<LinkItem> {
  const rec = await getRecord(slug);
  if (!rec) throw new Error('Link not found.');
  if (payload.title) rec.title = payload.title;
  if (Object.prototype.hasOwnProperty.call(payload, 'expiresAt')) rec.expiresAt = payload.expiresAt ?? null;
  if (Object.prototype.hasOwnProperty.call(payload, 'maxDownloads')) rec.maxDownloads = payload.maxDownloads ?? null;
  if (typeof payload.revoked === 'boolean') rec.revoked = payload.revoked;
  if (payload.removePassword) {
    rec.passwordHash = null;
    rec.passwordSalt = null;
  } else if (payload.password) {
    const h = await hashLocalPassword(payload.password);
    rec.passwordHash = h.hash;
    rec.passwordSalt = h.salt;
  }
  rec.updatedAt = new Date().toISOString();
  await putRecord(rec);
  return toDto(rec);
}

export async function localDeleteLink(slug: string): Promise<void> {
  await removeRecord(slug);
}

export async function localFetchPreview(slug: string): Promise<DashboardFilePreview> {
  const rec = await getRecord(slug);
  if (!rec) throw new Error('Link not found.');
  const dto = toDto(rec);
  const textContent = rec.textContent ?? (dto.isCodePreviewable && rec.blob ? await rec.blob.text() : null);
  return {
    slug: rec.slug,
    title: rec.title,
    kind: rec.kind,
    fileName: rec.fileName,
    mimeType: rec.mimeType,
    sizeBytes: rec.sizeBytes,
    targetUrl: rec.targetUrl,
    canInlinePreview: Boolean(dto.canInlinePreview),
    isCodePreviewable: Boolean(dto.isCodePreviewable),
    languageLabel: dto.languageLabel ?? null,
    textContent,
    lineCount: textContent ? textContent.split(/\r?\n/).length : 0,
  };
}

export async function localGetBlobUrl(slug: string): Promise<string | null> {
  const rec = await getRecord(slug);
  if (!rec) return null;
  if (rec.blob) return URL.createObjectURL(rec.blob);
  if (rec.textContent !== null) {
    return URL.createObjectURL(new Blob([rec.textContent], { type: 'text/plain;charset=utf-8' }));
  }
  return null;
}

export async function localFetchPublicShare(slug: string): Promise<PublicShareInfo> {
  const rec = await getRecord(slug);
  if (!rec) throw new Error('This link does not exist or has been deleted.');
  const dto = toDto(rec);
  const accessible = dto.status === 'active' || dto.status === 'expiring_soon';
  if (accessible) {
    rec.viewCount += 1;
    await putRecord(rec);
  }
  return {
    slug: rec.slug,
    title: rec.title,
    kind: rec.kind,
    fileName: rec.fileName,
    mimeType: rec.mimeType,
    sizeBytes: rec.sizeBytes,
    hasPassword: dto.hasPassword,
    expiresAt: rec.expiresAt,
    maxDownloads: rec.maxDownloads,
    downloadCount: rec.downloadCount,
    viewCount: rec.viewCount,
    status: dto.status,
    createdAt: rec.createdAt,
    canInlinePreview: dto.canInlinePreview,
    isCodePreviewable: dto.isCodePreviewable,
    languageLabel: dto.languageLabel,
    textContent: accessible && !dto.hasPassword ? rec.textContent : undefined,
    textLanguage: accessible && !dto.hasPassword ? rec.textLanguage : undefined,
    targetUrl: accessible && !dto.hasPassword ? rec.targetUrl : undefined,
  };
}

export async function localUnlockPublicShare(slug: string, password: string): Promise<UnlockResponse> {
  const rec = await getRecord(slug);
  if (!rec) throw new Error('Link not found.');
  if (rec.passwordHash && rec.passwordSalt) {
    const check = await hashLocalPassword(password, rec.passwordSalt);
    if (check.hash !== rec.passwordHash) {
      throw new Error('Incorrect password. Please try again.');
    }
  }
  return {
    token: `local-${crypto.randomUUID()}`,
    expiresInSeconds: 900,
    textContent: rec.textContent,
    textLanguage: rec.textLanguage,
    targetUrl: rec.targetUrl,
  };
}
