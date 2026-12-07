/**
 * Guard: OTP / auth-link auto-delete helpers stay consistent.
 * Run: node --import ./scripts/ts-extensionless-resolve.mjs --experimental-strip-types scripts/verify-email-otp-expiry.ts
 */
import assert from 'node:assert/strict';
import {
  effectiveOtpDeleteAfterAt,
  inboxNeedsOtpDeleteAfterBackfill,
  isOtpDeleteAfterExpired,
} from '../src/lib/emailOtpExpiry.ts';

{
  const receivedAt = '2026-12-01T13:53:00.000Z';
  const withStored = effectiveOtpDeleteAfterAt({
    deleteAfterAt: '2026-12-01T13:58:00.000Z',
    receivedAt,
    ttlMinutes: 5,
  });
  assert.equal(withStored, '2026-12-01T13:58:00.000Z');

  const synthesized = effectiveOtpDeleteAfterAt({
    deleteAfterAt: null,
    receivedAt,
    ttlMinutes: 5,
  });
  assert.equal(synthesized, '2026-12-01T13:58:00.000Z');

  const disabled = effectiveOtpDeleteAfterAt({
    deleteAfterAt: null,
    receivedAt,
    ttlMinutes: 0,
  });
  assert.equal(disabled, null);

  console.log('ok — effectiveOtpDeleteAfterAt prefers stored, else received+TTL');
}

{
  assert.equal(isOtpDeleteAfterExpired('2026-12-01T13:58:00.000Z', Date.parse('2026-12-01T14:00:00.000Z')), true);
  assert.equal(isOtpDeleteAfterExpired('2026-12-01T13:58:00.000Z', Date.parse('2026-12-01T13:57:00.000Z')), false);
  assert.equal(isOtpDeleteAfterExpired(null), false);
  console.log('ok — isOtpDeleteAfterExpired');
}

{
  assert.equal(
    inboxNeedsOtpDeleteAfterBackfill({
      deleteAfterAt: null,
      verificationCode: '94043',
      category: 'otp',
    }),
    true,
  );
  assert.equal(
    inboxNeedsOtpDeleteAfterBackfill({
      deleteAfterAt: '2026-12-01T13:58:00.000Z',
      verificationCode: '94043',
    }),
    false,
  );
  assert.equal(
    inboxNeedsOtpDeleteAfterBackfill({
      deleteAfterAt: null,
      category: 'review',
    }),
    false,
  );
  console.log('ok — inboxNeedsOtpDeleteAfterBackfill');
}

console.log('all email OTP expiry checks passed');
