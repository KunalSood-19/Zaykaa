/**
 * @file passwordReset.js
 * @description Client workflow utilities for multi-step password recovery and OTP verification.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const RESET_CODE_LENGTH = 6;
export const MIN_PASSWORD_LENGTH = 8;

export function normalizeResetCode(value) {
  return String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, RESET_CODE_LENGTH);
}

export function validateResetEmail(email) {
  const trimmed = String(email ?? '').trim();
  if (!trimmed) return 'Please enter the email address for your account.';
  if (!EMAIL_PATTERN.test(trimmed)) return 'Please enter a valid email address.';
  return null;
}

export function validateNewPassword(password) {
  if (!password) return 'Please choose a new password.';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

export function validateResetSubmission({ code, password, confirmPassword }) {
  if (!new RegExp(`^\\d{${RESET_CODE_LENGTH}}$`).test(String(code ?? '').trim())) {
    return `Enter the ${RESET_CODE_LENGTH}-digit code from your reset email.`;
  }
  const passwordError = validateNewPassword(password);
  if (passwordError) return passwordError;
  if (password !== confirmPassword) return 'The two passwords do not match.';
  return null;
}

/**
 * Rough password quality signal used by the optional strength meter.
 * Returns a 0-4 score and a short human label.
 */
export function passwordStrength(password) {
  const value = String(password ?? '');
  if (!value) return { score: 0, label: '' };

  let score = 0;
  if (value.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) && /[^A-Za-z0-9]/.test(value)) score += 1;

  const clamped = Math.min(score, 4);
  const labels = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'];
  return { score: clamped, label: labels[clamped] };
}

export function strengthTone(score) {
  if (score >= 3) return 'is-strong';
  if (score === 2) return 'is-medium';
  return '';
}

// Auth: Helper functions coordinating password reset token submission and validation.
