import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock, RefreshCw, ShieldOff, X } from 'lucide-react';
import type { LinkItem, UpdateLinkPayload } from '../types';
import {
  computePresetExpirationIso,
  generateRandomPassword,
  getMinDateTimeLocalValue,
  toDateTimeLocalValue,
} from '../utils/format';

interface EditLinkModalProps {
  link: LinkItem;
  onClose: () => void;
  onSave: (slug: string, payload: UpdateLinkPayload) => Promise<void>;
}

type ExpiryMode = 'keep' | 'never' | '24h' | '7d' | '30d' | 'custom';

export function EditLinkModal({ link, onClose, onSave }: EditLinkModalProps) {
  const [title, setTitle] = useState(link.title);
  const [expiryMode, setExpiryMode] = useState<ExpiryMode>(link.expiresAt ? 'custom' : 'never');
  const [customExpiry, setCustomExpiry] = useState(toDateTimeLocalValue(link.expiresAt));
  const [maxDownloads, setMaxDownloads] = useState<string>(
    link.maxDownloads !== null ? String(link.maxDownloads) : ''
  );
  const [revoked, setRevoked] = useState(link.revoked);

  const [passwordAction, setPasswordAction] = useState<'keep' | 'set' | 'remove'>('keep');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload: UpdateLinkPayload = {
      title: title.trim() || link.title,
      revoked,
    };

    if (expiryMode === 'never') {
      payload.expiresAt = null;
    } else if (expiryMode === 'custom') {
      if (!customExpiry) {
        setError('Please pick a custom expiration date and time, or choose Never.');
        return;
      }
      const parsed = new Date(customExpiry);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setError('Expiration date must be in the future.');
        return;
      }
      payload.expiresAt = parsed.toISOString();
    } else if (expiryMode !== 'keep') {
      payload.expiresAt = computePresetExpirationIso(expiryMode);
    }

    if (maxDownloads.trim() === '') {
      payload.maxDownloads = null;
    } else {
      const n = Number(maxDownloads);
      if (!Number.isInteger(n) || n < 1) {
        setError('Max downloads must be a whole number of at least 1.');
        return;
      }
      payload.maxDownloads = n;
    }

    if (passwordAction === 'remove') {
      payload.removePassword = true;
    } else if (passwordAction === 'set') {
      if (!newPassword.trim()) {
        setError('Please enter a new password.');
        return;
      }
      payload.password = newPassword;
    }

    setSaving(true);
    try {
      await onSave(link.slug, payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update link.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-link-title"
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="min-w-0">
            <h2 id="edit-link-title" className="text-base font-semibold text-slate-900">
              Manage Link Settings
            </h2>
            <p className="mt-0.5 font-mono text-xs text-slate-500">/s/{link.slug}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="edit-title" className="block text-xs font-medium text-slate-700">
              Display Title
            </label>
            <input
              id="edit-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={140}
              className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            />
          </div>

          {/* Expiration controls */}
          <div>
            <label className="block text-xs font-medium text-slate-700">Expiration Date</label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(
                [
                  ['never', 'Never'],
                  ['24h', '+24 Hours'],
                  ['7d', '+7 Days'],
                  ['30d', '+30 Days'],
                  ['custom', 'Custom Date'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setExpiryMode(value)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    expiryMode === value
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {expiryMode === 'custom' && (
              <input
                type="datetime-local"
                value={customExpiry}
                min={getMinDateTimeLocalValue()}
                onChange={(e) => setCustomExpiry(e.target.value)}
                className="mt-2.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
            )}
          </div>

          {/* Password protection controls */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">Password Protection</label>
              <span className="text-xs text-slate-500">
                {link.hasPassword ? 'Currently protected' : 'Currently public'}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setPasswordAction('keep')}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  passwordAction === 'keep'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Keep Current
              </button>
              <button
                type="button"
                onClick={() => setPasswordAction('set')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  passwordAction === 'set'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                {link.hasPassword ? 'Change Password' : 'Add Password'}
              </button>
              {link.hasPassword && (
                <button
                  type="button"
                  onClick={() => setPasswordAction('remove')}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    passwordAction === 'remove'
                      ? 'border-red-600 bg-red-50 text-red-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ShieldOff className="h-3.5 w-3.5" />
                  Remove Password
                </button>
              )}
            </div>

            {passwordAction === 'set' && (
              <div className="mt-2.5 flex items-center gap-2">
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new access password"
                    maxLength={128}
                    className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-9 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewPassword(generateRandomPassword(12));
                    setShowPassword(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Generate
                </button>
              </div>
            )}
          </div>

          {/* Max downloads & Revoke */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-max-dl" className="block text-xs font-medium text-slate-700">
                Max Downloads
              </label>
              <input
                id="edit-max-dl"
                type="number"
                min={1}
                max={1000000}
                value={maxDownloads}
                onChange={(e) => setMaxDownloads(e.target.value)}
                placeholder="Unlimited"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Used so far: {link.downloadCount}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Link Availability</label>
              <button
                type="button"
                onClick={() => setRevoked((v) => !v)}
                className={`mt-1.5 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  revoked
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                <span>{revoked ? 'Revoked (Access blocked)' : 'Enabled (Publicly reachable)'}</span>
                <span className="underline">{revoked ? 'Restore' : 'Revoke'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
