export type LinkKind = 'file' | 'image' | 'text' | 'url';

export type LinkStatus =
  | 'active'
  | 'expiring_soon'
  | 'expired'
  | 'limit_reached'
  | 'revoked';

export interface LinkItem {
  id: string;
  slug: string;
  title: string;
  kind: LinkKind;
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  textLanguage: string | null;
  targetUrl: string | null;
  hasPassword: boolean;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  viewCount: number;
  revoked: boolean;
  status: LinkStatus;
  canInlinePreview?: boolean;
  isCodePreviewable?: boolean;
  languageLabel?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardFilePreview {
  slug: string;
  title: string;
  kind: LinkKind;
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  targetUrl: string | null;
  canInlinePreview: boolean;
  isCodePreviewable: boolean;
  languageLabel: string | null;
  textContent: string | null;
  lineCount: number;
}

export interface DashboardStats {
  totalLinks: number;
  activeLinks: number;
  protectedLinks: number;
  expiredOrRevoked: number;
  totalDownloads: number;
  totalViews: number;
  totalStorageBytes: number;
}

export interface LinksListResponse {
  links: LinkItem[];
  stats: DashboardStats;
}

export interface PublicShareInfo {
  slug: string;
  title: string;
  kind: LinkKind;
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  hasPassword: boolean;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  viewCount: number;
  status: LinkStatus;
  createdAt: string;
  // Only populated when unlocked or non-password-protected and active
  textContent?: string | null;
  textLanguage?: string | null;
  targetUrl?: string | null;
  canInlinePreview?: boolean;
  isCodePreviewable?: boolean;
  languageLabel?: string | null;
}

export interface UnlockResponse {
  token: string;
  expiresInSeconds: number;
  textContent?: string | null;
  textLanguage?: string | null;
  targetUrl?: string | null;
}

export interface UpdateLinkPayload {
  title?: string;
  expiresAt?: string | null;
  maxDownloads?: number | null;
  revoked?: boolean;
  password?: string;
  removePassword?: boolean;
}
