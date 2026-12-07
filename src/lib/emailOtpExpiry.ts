/**
 * OTP / auth-link auto-delete timestamps.
 * Prefer the stored delete_after_at; when missing (legacy rows, removed SQL
 * backfill), derive received_at + TTL so cleanup and dashboard cards still expire.
 */

/** Effective auto-delete ISO timestamp, or null when TTL is disabled / unknown. */
export function effectiveOtpDeleteAfterAt(opts: {
  deleteAfterAt?: string | null;
  receivedAt?: string | null;
  ttlMinutes: number;
}): string | null {
  const existing = String(opts.deleteAfterAt || '').trim();
  if (existing) return existing;
  const ttl = Number(opts.ttlMinutes);
  if (!Number.isFinite(ttl) || ttl <= 0) return null;
  const received = opts.receivedAt ? new Date(opts.receivedAt).getTime() : NaN;
  if (!Number.isFinite(received)) return null;
  return new Date(received + ttl * 60_000).toISOString();
}

export function isOtpDeleteAfterExpired(
  iso: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!iso) return false;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) && ms <= now;
}

/** Rows that should get delete_after_at when the column is still null. */
export function inboxNeedsOtpDeleteAfterBackfill(row: {
  deleteAfterAt?: string | null;
  verificationCode?: string | null;
  actionUrl?: string | null;
  category?: string | null;
}): boolean {
  if (String(row.deleteAfterAt || '').trim()) return false;
  if (row.verificationCode || row.actionUrl) return true;
  const cat = String(row.category || '').toLowerCase();
  return cat === 'otp' || cat === 'auth_link';
}
