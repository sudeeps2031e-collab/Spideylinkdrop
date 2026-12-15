import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import multer from 'multer';

type LinkKind = 'file' | 'image' | 'text' | 'url';
type LinkStatus = 'active' | 'expiring_soon' | 'expired' | 'limit_reached' | 'revoked';

interface StoredLink {
  id: string;
  slug: string;
  title: string;
  kind: LinkKind;
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  storageName: string | null;
  textContent: string | null;
  textLanguage: string | null;
  targetUrl: string | null;
  passwordHash: string | null;
  passwordSalt: string | null;
  passwordVersion: number;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  viewCount: number;
  revoked: boolean;
  createdAt: string;
  updatedAt: string;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB
const UNLOCK_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const EXPIRING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

function resolveWritableDataDir(): string {
  const candidates = [
    process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : null,
    process.env.VERCEL ? path.join(os.tmpdir(), 'droplink-data') : null,
    path.resolve(process.cwd(), 'data'),
    path.join(os.tmpdir(), 'droplink-data'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next writable candidate
    }
  }
  const fallback = path.join(os.tmpdir(), 'droplink-data');
  fs.mkdirSync(path.join(fallback, 'uploads'), { recursive: true });
  return fallback;
}

const DATA_DIR = resolveWritableDataDir();
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'links.json');

// Signing secret for short-lived password unlock tokens (never hardcoded)
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.randomBytes(32).toString('hex');

const RESERVED_SLUGS = new Set([
  'api',
  's',
  'f',
  'assets',
  'src',
  'favicon.ico',
  'robots.txt',
  'health',
  'admin',
  'dashboard',
]);

// Safe MIME types that can be previewed inline without script execution risk
const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
]);

const SAFE_INLINE_PREVIEW_MIMES = new Set([
  ...SAFE_INLINE_IMAGE_MIMES,
  'application/pdf',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'text/plain',
]);

const TEXT_CODE_EXTENSIONS: Record<string, string> = {
  '.txt': 'Plain Text',
  '.md': 'Markdown',
  '.mdx': 'MDX',
  '.json': 'JSON',
  '.jsonc': 'JSON',
  '.js': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.jsx': 'JSX',
  '.ts': 'TypeScript',
  '.tsx': 'TSX',
  '.py': 'Python',
  '.html': 'HTML',
  '.htm': 'HTML',
  '.css': 'CSS',
  '.scss': 'SCSS',
  '.sass': 'Sass',
  '.less': 'Less',
  '.xml': 'XML',
  '.svg': 'SVG',
  '.yaml': 'YAML',
  '.yml': 'YAML',
  '.toml': 'TOML',
  '.ini': 'INI',
  '.cfg': 'Config',
  '.conf': 'Config',
  '.env': 'Env',
  '.sql': 'SQL',
  '.sh': 'Shell',
  '.bash': 'Bash',
  '.zsh': 'Shell',
  '.ps1': 'PowerShell',
  '.bat': 'Batch',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.swift': 'Swift',
  '.go': 'Go',
  '.rs': 'Rust',
  '.c': 'C',
  '.h': 'C Header',
  '.cpp': 'C++',
  '.cc': 'C++',
  '.hpp': 'C++ Header',
  '.cs': 'C#',
  '.php': 'PHP',
  '.rb': 'Ruby',
  '.r': 'R',
  '.lua': 'Lua',
  '.dart': 'Dart',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.graphql': 'GraphQL',
  '.gql': 'GraphQL',
  '.csv': 'CSV',
  '.tsv': 'TSV',
  '.log': 'Log',
  '.dockerfile': 'Dockerfile',
  '.gitignore': 'Gitignore',
  '.prisma': 'Prisma',
  '.tf': 'Terraform',
};

const TEXT_CODE_MIMES = new Set([
  'application/json',
  'application/ld+json',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/xml',
  'application/xhtml+xml',
  'application/yaml',
  'application/x-yaml',
  'application/sql',
  'application/x-sh',
  'application/x-httpd-php',
  'application/x-python-code',
  'image/svg+xml',
]);

// In-memory store backed by atomic JSON persistence
let linksStore: StoredLink[] = loadStore();

function loadStore(): StoredLink[] {
  try {
    if (!fs.existsSync(DB_PATH)) {
      return [];
    }
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as StoredLink[];
    }
    return [];
  } catch (err) {
    console.error('Failed to read links store, starting empty:', err);
    return [];
  }
}

function saveStore(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(linksStore, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch (err) {
    console.error('Failed to persist links store to disk:', err);
  }
}

// Rate limiter for password unlock attempts (10 failed attempts / 5 min per IP+slug)
const unlockAttempts = new Map<string, { count: number; resetAt: number }>();

function checkUnlockRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = unlockAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    return true;
  }
  return entry.count < 10;
}

function recordFailedUnlock(key: string): void {
  const now = Date.now();
  const entry = unlockAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    unlockAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function clearFailedUnlock(key: string): void {
  unlockAttempts.delete(key);
}

function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function createUnlockToken(slug: string, passwordVersion: number): string {
  const payload = Buffer.from(
    JSON.stringify({
      slug,
      pv: passwordVersion,
      exp: Date.now() + UNLOCK_TOKEN_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyUnlockToken(token: string, slug: string, passwordVersion: number): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      slug?: string;
      pv?: number;
      exp?: number;
    };
    if (parsed.slug !== slug) return false;
    if (parsed.pv !== passwordVersion) return false;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

function extractToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (typeof req.query.token === 'string') {
    return req.query.token.trim();
  }
  return '';
}

function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName || 'file');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f"\\/:*?<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 180) || 'download';
}

function generateRandomSlug(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(7);
    let slug = '';
    for (let i = 0; i < 7; i++) {
      slug += alphabet[bytes[i] % alphabet.length];
    }
    if (!RESERVED_SLUGS.has(slug) && !linksStore.some((l) => l.slug === slug)) {
      return slug;
    }
  }
  return crypto.randomBytes(6).toString('hex');
}

function validateAndResolveSlug(
  customSlug: unknown
): { ok: true; slug: string } | { ok: false; error: string } {
  if (typeof customSlug !== 'string' || !customSlug.trim()) {
    return { ok: true, slug: generateRandomSlug() };
  }
  const normalized = customSlug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,47}$/.test(normalized)) {
    return {
      ok: false,
      error: 'Custom link alias must be 3–48 characters using letters, numbers, hyphens, or underscores.',
    };
  }
  if (RESERVED_SLUGS.has(normalized)) {
    return { ok: false, error: 'That link alias is reserved. Please choose another.' };
  }
  if (linksStore.some((l) => l.slug === normalized)) {
    return { ok: false, error: 'That custom link alias is already taken.' };
  }
  return { ok: true, slug: normalized };
}

function parseExpiresAt(
  raw: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Invalid expiration date format.' };
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: 'Invalid expiration date.' };
  }
  if (date.getTime() <= Date.now()) {
    return { ok: false, error: 'Expiration date must be in the future.' };
  }
  return { ok: true, value: date.toISOString() };
}

function parseMaxDownloads(
  raw: unknown
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 1_000_000) {
    return { ok: false, error: 'Max downloads must be a whole number between 1 and 1,000,000.' };
  }
  return { ok: true, value: num };
}

function computeStatus(link: StoredLink): LinkStatus {
  if (link.revoked) return 'revoked';
  if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
    return 'expired';
  }
  if (link.maxDownloads !== null && link.downloadCount >= link.maxDownloads) {
    return 'limit_reached';
  }
  if (
    link.expiresAt &&
    new Date(link.expiresAt).getTime() - Date.now() <= EXPIRING_SOON_WINDOW_MS
  ) {
    return 'expiring_soon';
  }
  return 'active';
}

function isLinkAccessible(link: StoredLink): boolean {
  const status = computeStatus(link);
  return status === 'active' || status === 'expiring_soon';
}

function resolveUploadPath(storageName: string): string | null {
  const base = path.basename(storageName);
  const resolved = path.resolve(UPLOADS_DIR, base);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function safeUnlinkUpload(storageName: string | null): void {
  if (!storageName) return;
  const resolved = resolveUploadPath(storageName);
  if (resolved && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch (err) {
      console.error('Failed to remove upload file:', err);
    }
  }
}

function detectLanguageLabel(link: StoredLink): string {
  if (link.kind === 'text') {
    switch (link.textLanguage) {
      case 'markdown':
        return 'Markdown';
      case 'json':
        return 'JSON';
      case 'code':
        return 'Code';
      default:
        return 'Plain Text';
    }
  }
  const lowerName = (link.fileName || '').toLowerCase();
  if (lowerName === 'dockerfile') return 'Dockerfile';
  if (lowerName === 'makefile') return 'Makefile';
  const ext = path.extname(lowerName);
  if (ext && TEXT_CODE_EXTENSIONS[ext]) {
    return TEXT_CODE_EXTENSIONS[ext];
  }
  const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
  if (baseMime === 'application/json') return 'JSON';
  if (baseMime === 'image/svg+xml') return 'SVG';
  if (baseMime.startsWith('text/')) {
    const sub = baseMime.slice(5);
    return sub ? sub.toUpperCase() : 'Text';
  }
  return 'Code / Text';
}

function isFileLikelyUtf8Text(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const sample = Buffer.alloc(4096);
      const bytesRead = fs.readSync(fd, sample, 0, 4096, 0);
      if (bytesRead === 0) return true;
      for (let i = 0; i < bytesRead; i++) {
        if (sample[i] === 0) return false;
      }
      return true;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function isTextCodePreviewable(link: StoredLink): boolean {
  if (link.kind === 'text') return true;
  if (link.kind === 'url') return false;
  if (link.sizeBytes > MAX_TEXT_BYTES) return false;

  const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
  if (SAFE_INLINE_IMAGE_MIMES.has(baseMime)) return false;
  if (
    baseMime === 'application/pdf' ||
    baseMime.startsWith('audio/') ||
    baseMime.startsWith('video/')
  ) {
    return false;
  }

  if (baseMime.startsWith('text/') || TEXT_CODE_MIMES.has(baseMime)) {
    return true;
  }

  const lowerName = (link.fileName || '').toLowerCase();
  const ext = path.extname(lowerName);
  if (
    (ext && Object.prototype.hasOwnProperty.call(TEXT_CODE_EXTENSIONS, ext)) ||
    lowerName === 'dockerfile' ||
    lowerName === 'makefile' ||
    lowerName === '.gitignore' ||
    lowerName === '.env'
  ) {
    return true;
  }

  if (
    (baseMime === '' || baseMime === 'application/octet-stream') &&
    link.storageName
  ) {
    const resolved = resolveUploadPath(link.storageName);
    if (resolved && fs.existsSync(resolved)) {
      return isFileLikelyUtf8Text(resolved);
    }
  }

  return false;
}

function readLinkTextContent(link: StoredLink): string | null {
  if (link.kind === 'text') {
    return link.textContent ?? '';
  }
  if (!isTextCodePreviewable(link) || !link.storageName) {
    return null;
  }
  const filePath = resolveUploadPath(link.storageName);
  if (!filePath || !fs.existsSync(filePath)) {
    return null;
  }
  return fs.readFileSync(filePath, 'utf8');
}

function canInlinePreview(link: StoredLink): boolean {
  if (link.kind === 'text') return true;
  if (link.kind === 'url') return false;
  if (isTextCodePreviewable(link)) return true;
  const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
  return SAFE_INLINE_PREVIEW_MIMES.has(baseMime);
}

function toDashboardDto(link: StoredLink) {
  return {
    id: link.id,
    slug: link.slug,
    title: link.title,
    kind: link.kind,
    fileName: link.fileName,
    mimeType: link.mimeType,
    sizeBytes: link.sizeBytes,
    textLanguage: link.textLanguage,
    targetUrl: link.targetUrl,
    hasPassword: Boolean(link.passwordHash),
    expiresAt: link.expiresAt,
    maxDownloads: link.maxDownloads,
    downloadCount: link.downloadCount,
    viewCount: link.viewCount,
    revoked: link.revoked,
    status: computeStatus(link),
    canInlinePreview: canInlinePreview(link),
    isCodePreviewable: isTextCodePreviewable(link),
    languageLabel: isTextCodePreviewable(link) ? detectLanguageLabel(link) : null,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
  };
}

function computeStats() {
  let activeLinks = 0;
  let protectedLinks = 0;
  let expiredOrRevoked = 0;
  let totalDownloads = 0;
  let totalViews = 0;
  let totalStorageBytes = 0;

  for (const link of linksStore) {
    const status = computeStatus(link);
    if (status === 'active' || status === 'expiring_soon') {
      activeLinks += 1;
    } else {
      expiredOrRevoked += 1;
    }
    if (link.passwordHash) {
      protectedLinks += 1;
    }
    totalDownloads += link.downloadCount;
    totalViews += link.viewCount;
    totalStorageBytes += link.sizeBytes;
  }

  return {
    totalLinks: linksStore.length,
    activeLinks,
    protectedLinks,
    expiredOrRevoked,
    totalDownloads,
    totalViews,
    totalStorageBytes,
  };
}

// Memory storage avoids diskStorage crashes on serverless filesystems and allows clean error handling
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      runtime: process.env.VERCEL ? 'vercel' : 'node',
    });
  });

  // ── Management API ──────────────────────────────────────────────────────────

  app.get('/api/links', (_req: Request, res: Response) => {
    const sorted = [...linksStore].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    res.json({
      links: sorted.map(toDashboardDto),
      stats: computeStats(),
    });
  });

  app.post('/api/links/upload', (req: Request, res: Response) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the 50 MB upload limit.' });
          return;
        }
        res.status(400).json({ error: 'Failed to process uploaded file.' });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer) {
        res.status(400).json({ error: 'Please select a file to upload.' });
        return;
      }

      const slugResult = validateAndResolveSlug(req.body?.customSlug);
      if (!slugResult.ok) {
        res.status(400).json({ error: slugResult.error });
        return;
      }

      const expResult = parseExpiresAt(req.body?.expiresAt);
      if (!expResult.ok) {
        res.status(400).json({ error: expResult.error });
        return;
      }

      const maxDlResult = parseMaxDownloads(req.body?.maxDownloads);
      if (!maxDlResult.ok) {
        res.status(400).json({ error: maxDlResult.error });
        return;
      }

      const safeName = sanitizeFileName(file.originalname);
      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const title = (rawTitle || safeName).slice(0, 140);
      const mimeType = file.mimetype || 'application/octet-stream';
      const kind: LinkKind = mimeType.toLowerCase().startsWith('image/') ? 'image' : 'file';

      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      let passwordHash: string | null = null;
      let passwordSalt: string | null = null;
      if (rawPassword.length > 0) {
        if (rawPassword.length > 128) {
          res.status(400).json({ error: 'Password must be 128 characters or fewer.' });
          return;
        }
        const hashed = hashPassword(rawPassword);
        passwordHash = hashed.hash;
        passwordSalt = hashed.salt;
      }

      const storageName = `${crypto.randomUUID()}.bin`;
      const destPath = resolveUploadPath(storageName);
      if (!destPath) {
        res.status(500).json({ error: 'Failed to resolve upload destination.' });
        return;
      }

      try {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        fs.writeFileSync(destPath, file.buffer);
      } catch (writeErr) {
        console.error('Failed to write uploaded file:', writeErr);
        res.status(500).json({ error: 'Server could not save uploaded file.' });
        return;
      }

      const now = new Date().toISOString();
      const record: StoredLink = {
        id: crypto.randomUUID(),
        slug: slugResult.slug,
        title,
        kind,
        fileName: safeName,
        mimeType,
        sizeBytes: file.size,
        storageName,
        textContent: null,
        textLanguage: null,
        targetUrl: null,
        passwordHash,
        passwordSalt,
        passwordVersion: 1,
        expiresAt: expResult.value,
        maxDownloads: maxDlResult.value,
        downloadCount: 0,
        viewCount: 0,
        revoked: false,
        createdAt: now,
        updatedAt: now,
      };

      linksStore.push(record);
      saveStore();
      res.status(201).json({ link: toDashboardDto(record) });
    });
  });

  app.post('/api/links/text', (req: Request, res: Response) => {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!content.trim()) {
      res.status(400).json({ error: 'Please enter some text or code to share.' });
      return;
    }
    const sizeBytes = Buffer.byteLength(content, 'utf8');
    if (sizeBytes > MAX_TEXT_BYTES) {
      res.status(413).json({ error: 'Text content exceeds the 2 MB limit.' });
      return;
    }

    const slugResult = validateAndResolveSlug(req.body?.customSlug);
    if (!slugResult.ok) {
      res.status(400).json({ error: slugResult.error });
      return;
    }

    const expResult = parseExpiresAt(req.body?.expiresAt);
    if (!expResult.ok) {
      res.status(400).json({ error: expResult.error });
      return;
    }

    const maxDlResult = parseMaxDownloads(req.body?.maxDownloads);
    if (!maxDlResult.ok) {
      res.status(400).json({ error: maxDlResult.error });
      return;
    }

    const allowedLanguages = new Set(['plain', 'markdown', 'json', 'code']);
    const language =
      typeof req.body?.language === 'string' && allowedLanguages.has(req.body.language)
        ? req.body.language
        : 'plain';

    const extMap: Record<string, string> = {
      plain: 'txt',
      markdown: 'md',
      json: 'json',
      code: 'txt',
    };

    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const title = (rawTitle || `Text Snippet (${slugResult.slug})`).slice(0, 140);
    const fileName = sanitizeFileName(
      `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'snippet'}.${extMap[language]}`
    );

    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    let passwordHash: string | null = null;
    let passwordSalt: string | null = null;
    if (rawPassword.length > 0) {
      if (rawPassword.length > 128) {
        res.status(400).json({ error: 'Password must be 128 characters or fewer.' });
        return;
      }
      const hashed = hashPassword(rawPassword);
      passwordHash = hashed.hash;
      passwordSalt = hashed.salt;
    }

    const now = new Date().toISOString();
    const record: StoredLink = {
      id: crypto.randomUUID(),
      slug: slugResult.slug,
      title,
      kind: 'text',
      fileName,
      mimeType: 'text/plain; charset=utf-8',
      sizeBytes,
      storageName: null,
      textContent: content,
      textLanguage: language,
      targetUrl: null,
      passwordHash,
      passwordSalt,
      passwordVersion: 1,
      expiresAt: expResult.value,
      maxDownloads: maxDlResult.value,
      downloadCount: 0,
      viewCount: 0,
      revoked: false,
      createdAt: now,
      updatedAt: now,
    };

    linksStore.push(record);
    saveStore();
    res.status(201).json({ link: toDashboardDto(record) });
  });

  app.post('/api/links/url', (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.targetUrl === 'string' ? req.body.targetUrl.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please enter a destination URL.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Please enter a valid URL starting with https:// or http://.' });
      return;
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      res.status(400).json({ error: 'Only http:// and https:// URLs are allowed.' });
      return;
    }

    const slugResult = validateAndResolveSlug(req.body?.customSlug);
    if (!slugResult.ok) {
      res.status(400).json({ error: slugResult.error });
      return;
    }

    const expResult = parseExpiresAt(req.body?.expiresAt);
    if (!expResult.ok) {
      res.status(400).json({ error: expResult.error });
      return;
    }

    const maxDlResult = parseMaxDownloads(req.body?.maxDownloads);
    if (!maxDlResult.ok) {
      res.status(400).json({ error: maxDlResult.error });
      return;
    }

    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const title = (rawTitle || parsedUrl.hostname).slice(0, 140);

    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    let passwordHash: string | null = null;
    let passwordSalt: string | null = null;
    if (rawPassword.length > 0) {
      if (rawPassword.length > 128) {
        res.status(400).json({ error: 'Password must be 128 characters or fewer.' });
        return;
      }
      const hashed = hashPassword(rawPassword);
      passwordHash = hashed.hash;
      passwordSalt = hashed.salt;
    }

    const normalizedUrl = parsedUrl.toString();
    const now = new Date().toISOString();
    const record: StoredLink = {
      id: crypto.randomUUID(),
      slug: slugResult.slug,
      title,
      kind: 'url',
      fileName: null,
      mimeType: 'text/uri-list',
      sizeBytes: Buffer.byteLength(normalizedUrl, 'utf8'),
      storageName: null,
      textContent: null,
      textLanguage: null,
      targetUrl: normalizedUrl,
      passwordHash,
      passwordSalt,
      passwordVersion: 1,
      expiresAt: expResult.value,
      maxDownloads: maxDlResult.value,
      downloadCount: 0,
      viewCount: 0,
      revoked: false,
      createdAt: now,
      updatedAt: now,
    };

    linksStore.push(record);
    saveStore();
    res.status(201).json({ link: toDashboardDto(record) });
  });

  app.patch('/api/links/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }

    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      link.title = req.body.title.trim().slice(0, 140);
    }

    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'expiresAt')) {
      const expResult = parseExpiresAt(req.body.expiresAt);
      if (!expResult.ok) {
        res.status(400).json({ error: expResult.error });
        return;
      }
      link.expiresAt = expResult.value;
    }

    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'maxDownloads')) {
      const maxDlResult = parseMaxDownloads(req.body.maxDownloads);
      if (!maxDlResult.ok) {
        res.status(400).json({ error: maxDlResult.error });
        return;
      }
      link.maxDownloads = maxDlResult.value;
    }

    if (typeof req.body?.revoked === 'boolean') {
      link.revoked = req.body.revoked;
    }

    if (req.body?.removePassword === true) {
      link.passwordHash = null;
      link.passwordSalt = null;
      link.passwordVersion += 1;
    } else if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
      if (req.body.password.length > 128) {
        res.status(400).json({ error: 'Password must be 128 characters or fewer.' });
        return;
      }
      const hashed = hashPassword(req.body.password);
      link.passwordHash = hashed.hash;
      link.passwordSalt = hashed.salt;
      link.passwordVersion += 1;
    }

    link.updatedAt = new Date().toISOString();
    saveStore();
    res.json({ link: toDashboardDto(link) });
  });

  app.get('/api/links/:slug/preview', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }

    const codePreviewable = isTextCodePreviewable(link);
    const textContent = codePreviewable ? readLinkTextContent(link) : null;

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      slug: link.slug,
      title: link.title,
      kind: link.kind,
      fileName: link.fileName,
      mimeType: link.mimeType,
      sizeBytes: link.sizeBytes,
      targetUrl: link.targetUrl,
      canInlinePreview: canInlinePreview(link),
      isCodePreviewable: codePreviewable,
      languageLabel: codePreviewable ? detectLanguageLabel(link) : null,
      textContent,
      lineCount: textContent !== null ? textContent.split(/\r?\n/).length : 0,
    });
  });

  app.get('/api/links/:slug/content', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    if (link.kind === 'text') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(link.textContent ?? '');
      return;
    }

    if (!link.storageName) {
      res.status(404).json({ error: 'File payload missing.' });
      return;
    }

    const filePath = resolveUploadPath(link.storageName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File no longer exists on server.' });
      return;
    }

    const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
    if (SAFE_INLINE_PREVIEW_MIMES.has(baseMime)) {
      res.setHeader('Content-Type', baseMime);
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
      res.setHeader('Content-Disposition', `inline; filename="${sanitizeFileName(link.fileName || link.slug)}"`);
    } else {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFileName(link.fileName || link.slug)}"`);
    }

    fs.createReadStream(filePath).pipe(res);
  });

  app.get('/api/links/:slug/download', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    const safeFileName = sanitizeFileName(link.fileName || `${link.slug}.txt`);
    if (link.kind === 'text') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.send(link.textContent ?? '');
      return;
    }

    if (!link.storageName) {
      res.status(404).json({ error: 'File payload missing.' });
      return;
    }

    const filePath = resolveUploadPath(link.storageName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File no longer exists on server.' });
      return;
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    fs.createReadStream(filePath).pipe(res);
  });

  app.delete('/api/links/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const idx = linksStore.findIndex((l) => l.slug === slug);
    if (idx === -1) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }
    const [removed] = linksStore.splice(idx, 1);
    safeUnlinkUpload(removed.storageName);
    saveStore();
    res.json({ deleted: true, slug });
  });

  // ── Public Share Access Endpoints ───────────────────────────────────────────

  app.get('/api/shares/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'This link does not exist or has been deleted.' });
      return;
    }

    const status = computeStatus(link);
    const accessible = isLinkAccessible(link);
    const hasPassword = Boolean(link.passwordHash);

    if (accessible) {
      link.viewCount += 1;
      saveStore();
    }

    const codePreviewable = isTextCodePreviewable(link);
    const payload: Record<string, unknown> = {
      slug: link.slug,
      title: link.title,
      kind: link.kind,
      fileName: link.fileName,
      mimeType: link.mimeType,
      sizeBytes: link.sizeBytes,
      hasPassword,
      expiresAt: link.expiresAt,
      maxDownloads: link.maxDownloads,
      downloadCount: link.downloadCount,
      viewCount: link.viewCount,
      status,
      createdAt: link.createdAt,
      canInlinePreview: canInlinePreview(link),
      isCodePreviewable: codePreviewable,
      languageLabel: codePreviewable ? detectLanguageLabel(link) : null,
    };

    if (accessible && !hasPassword) {
      if (codePreviewable) {
        payload.textContent = readLinkTextContent(link);
        payload.textLanguage = link.textLanguage;
      } else if (link.kind === 'url') {
        payload.targetUrl = link.targetUrl;
      }
    }

    res.json(payload);
  });

  app.get('/api/shares/:slug/text', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }
    if (!isLinkAccessible(link)) {
      res.status(410).json({ error: 'This link is no longer available.' });
      return;
    }
    if (link.passwordHash) {
      const token = extractToken(req);
      if (!verifyUnlockToken(token, link.slug, link.passwordVersion)) {
        res.status(401).json({ error: 'Password unlock required.' });
        return;
      }
    }
    if (!isTextCodePreviewable(link)) {
      res.status(400).json({ error: 'This file cannot be previewed as text or code.' });
      return;
    }

    const content = readLinkTextContent(link);
    if (content === null) {
      res.status(404).json({ error: 'File content could not be read.' });
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      content,
      fileName: link.fileName || `${link.slug}.txt`,
      languageLabel: detectLanguageLabel(link),
      lineCount: content.split(/\r?\n/).length,
      sizeBytes: link.sizeBytes,
    });
  });

  app.post('/api/shares/:slug/unlock', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }
    if (!isLinkAccessible(link)) {
      res.status(410).json({ error: 'This link is no longer available.', status: computeStatus(link) });
      return;
    }
    const codePreviewable = isTextCodePreviewable(link);
    if (!link.passwordHash || !link.passwordSalt) {
      const token = createUnlockToken(link.slug, link.passwordVersion);
      res.json({
        token,
        expiresInSeconds: UNLOCK_TOKEN_TTL_MS / 1000,
        textContent: codePreviewable ? readLinkTextContent(link) : undefined,
        textLanguage: link.kind === 'text' ? link.textLanguage : undefined,
        targetUrl: link.kind === 'url' ? link.targetUrl : undefined,
      });
      return;
    }

    const rateKey = `${req.ip || 'unknown'}:${slug}`;
    if (!checkUnlockRateLimit(rateKey)) {
      res.status(429).json({
        error: 'Too many incorrect password attempts. Please wait 5 minutes and try again.',
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || !verifyPassword(password, link.passwordSalt, link.passwordHash)) {
      recordFailedUnlock(rateKey);
      res.status(401).json({ error: 'Incorrect password. Please try again.' });
      return;
    }

    clearFailedUnlock(rateKey);
    const token = createUnlockToken(link.slug, link.passwordVersion);
    res.json({
      token,
      expiresInSeconds: UNLOCK_TOKEN_TTL_MS / 1000,
      textContent: codePreviewable ? readLinkTextContent(link) : undefined,
      textLanguage: link.kind === 'text' ? link.textLanguage : undefined,
      targetUrl: link.kind === 'url' ? link.targetUrl : undefined,
    });
  });

  app.get('/api/shares/:slug/content', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }
    if (!isLinkAccessible(link)) {
      res.status(410).json({ error: 'This link is no longer available.' });
      return;
    }
    if (link.passwordHash) {
      const token = extractToken(req);
      if (!verifyUnlockToken(token, link.slug, link.passwordVersion)) {
        res.status(401).json({ error: 'Password unlock required.' });
        return;
      }
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    if (link.kind === 'text') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(link.textContent ?? '');
      return;
    }

    if (!link.storageName) {
      res.status(404).json({ error: 'File payload missing.' });
      return;
    }

    const filePath = resolveUploadPath(link.storageName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File no longer exists on server.' });
      return;
    }

    const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
    if (SAFE_INLINE_PREVIEW_MIMES.has(baseMime)) {
      res.setHeader('Content-Type', baseMime);
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
      res.setHeader('Content-Disposition', `inline; filename="${sanitizeFileName(link.fileName || link.slug)}"`);
    } else {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFileName(link.fileName || link.slug)}"`);
    }

    fs.createReadStream(filePath).pipe(res);
  });

  app.get('/api/shares/:slug/download', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.status(404).json({ error: 'Link not found.' });
      return;
    }
    if (!isLinkAccessible(link)) {
      res.status(410).json({ error: 'This link is no longer available.' });
      return;
    }
    if (link.passwordHash) {
      const token = extractToken(req);
      if (!verifyUnlockToken(token, link.slug, link.passwordVersion)) {
        res.status(401).json({ error: 'Password unlock required.' });
        return;
      }
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    const safeFileName = sanitizeFileName(link.fileName || `${link.slug}.txt`);

    if (link.kind === 'text') {
      link.downloadCount += 1;
      saveStore();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.send(link.textContent ?? '');
      return;
    }

    if (link.kind === 'url' && link.targetUrl) {
      link.downloadCount += 1;
      saveStore();
      res.redirect(302, link.targetUrl);
      return;
    }

    if (!link.storageName) {
      res.status(404).json({ error: 'File payload missing.' });
      return;
    }

    const filePath = resolveUploadPath(link.storageName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File no longer exists on server.' });
      return;
    }

    link.downloadCount += 1;
    saveStore();

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    fs.createReadStream(filePath).pipe(res);
  });

  // ── Direct Public Raw Asset URL (/f/:slug) ──────────────────────────────────

  app.get('/f/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const link = linksStore.find((l) => l.slug === slug);
    if (!link) {
      res.redirect(302, `/s/${encodeURIComponent(slug)}`);
      return;
    }

    if (!isLinkAccessible(link) || link.passwordHash) {
      res.redirect(302, `/s/${encodeURIComponent(link.slug)}`);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (link.kind === 'url' && link.targetUrl) {
      link.downloadCount += 1;
      saveStore();
      res.redirect(302, link.targetUrl);
      return;
    }

    if (link.kind === 'text') {
      link.viewCount += 1;
      saveStore();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(link.textContent ?? '');
      return;
    }

    if (!link.storageName) {
      res.status(404).send('File not found.');
      return;
    }

    const filePath = resolveUploadPath(link.storageName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).send('File not found.');
      return;
    }

    const baseMime = (link.mimeType || '').split(';')[0].trim().toLowerCase();
    const safeName = sanitizeFileName(link.fileName || link.slug);

    if (SAFE_INLINE_IMAGE_MIMES.has(baseMime) || baseMime === 'application/pdf') {
      link.viewCount += 1;
      saveStore();
      res.setHeader('Content-Type', baseMime);
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    } else {
      link.downloadCount += 1;
      saveStore();
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    fs.createReadStream(filePath).pipe(res);
  });

  // Error handler for API routes
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  return app;
}

const app = createApiApp();
export default app;
