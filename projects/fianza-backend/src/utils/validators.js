const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SELF_REGISTER_ROLES = new Set(['tenant', 'landlord']);

function requireNonEmptyString(value, fieldName, maxLen = 256) {
  if (typeof value !== 'string') {
    return { ok: false, error: `${fieldName} must be a string` };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: false, error: `${fieldName} is required` };
  }
  if (trimmed.length > maxLen) {
    return { ok: false, error: `${fieldName} exceeds maximum length of ${maxLen}` };
  }
  return { ok: true, value: trimmed };
}

function validateEmail(value) {
  const str = requireNonEmptyString(value, 'email', 254);
  if (!str.ok) return str;
  const normalized = str.value.toLowerCase();
  if (!EMAIL_RE.test(normalized)) {
    return { ok: false, error: 'Invalid email address' };
  }
  return { ok: true, value: normalized };
}

function validatePassword(value) {
  if (typeof value !== 'string') {
    return { ok: false, error: 'password must be a string' };
  }
  const bytes = Buffer.byteLength(value, 'utf8');
  if (bytes < 8 || bytes > 72) {
    return { ok: false, error: 'password must be between 8 and 72 bytes' };
  }
  return { ok: true, value };
}

function validateSelfRegisterRole(value) {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: 'tenant' };
  }
  if (typeof value !== 'string' || !SELF_REGISTER_ROLES.has(value)) {
    return { ok: false, error: 'role must be tenant or landlord' };
  }
  return { ok: true, value };
}

module.exports = {
  requireNonEmptyString,
  validateEmail,
  validatePassword,
  validateSelfRegisterRole,
};
