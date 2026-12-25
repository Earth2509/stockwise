export const bcryptCost = 12;

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;

  const email = value.trim().toLowerCase();
  return Buffer.byteLength(email, 'utf8') <= 254 && !/[\x00-\x1F\x7F]/.test(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : null;
}

export function isBcryptPassword(value) {
  return typeof value === 'string' && value.length > 0 && Buffer.byteLength(value, 'utf8') <= 72;
}

export function isNewPassword(value) {
  return isBcryptPassword(value) && [...value].length >= 15 && Boolean(value.trim());
}
