export const FINGERPRINT_PREFIX = "sha256:";
export const FINGERPRINT_HEX_LENGTH = 64;

const FINGERPRINT_RE = /^sha256:[0-9a-f]{64}$/;

/** Normalise and validate a `sha256:<64 hex>` fingerprint reference. */
export function normaliseReply(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  return FINGERPRINT_RE.test(value) ? value : null;
}

export function isFingerprint(raw: string): boolean {
  return normaliseReply(raw) !== null;
}
