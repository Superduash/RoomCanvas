/**
 * Safe ID parsing and validation utilities.
 */

export function toId(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isInteger(n) && n > 0 ? n : null;
}
