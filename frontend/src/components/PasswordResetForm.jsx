import { useState } from 'react';
import { api } from '../lib/api.js';
import PasswordField from './PasswordField.jsx';
import {
  normalizeResetCode,
  validateResetEmail,
  validateResetSubmission,
} from '../lib/passwordReset.js';

const CLASSES = {
  customer: {
    group: 'form-group-luxury',
    label: 'form-label-luxury',
    input: 'luxury-form-input',
    submit: 'btn-primary auth-submit-btn',
  },
  partner: {
    group: 'form-group',
    label: 'form-label',
    input: 'form-input',
    submit: 'btn btn-primary',
  },
};

/**
 * Two-step password recovery: request a code for an email, then exchange the
 * code for a new password. Shared by all three portals.
 */
export default function PasswordResetForm({ variant = 'partner', initialEmail = '', onCancel, onSuccess }) {
  const classes = CLASSES[variant] || CLASSES.partner;
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devCode, setDevCode] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const requestCode = async (event) => {
    event.preventDefault();
    setError('');
    const emailError = validateResetEmail(email);
    if (emailError) {
      setError(emailError);
      return;
    }

    setSubmitting(true);
    try {
      const response = await api.requestPasswordReset(email.trim());
      const issuedCode = response?.data?.resetCode || '';
      setDevCode(issuedCode);
      setNotice(response?.data?.message || response?.message || '');
      setCode('');
      setPassword('');
      setConfirmPassword('');
      setStep('reset');
    } catch (err) {
      setError(err.message || 'Could not start password recovery. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitReset = async (event) => {
    event.preventDefault();
    setError('');
    const validationError = validateResetSubmission({ code, password, confirmPassword });
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const response = await api.resetPassword({
        email: email.trim(),
        code: code.trim(),
        password,
      });
      onSuccess?.({
        email: email.trim(),
        message: response?.message || 'Password updated. Sign in with your new password.',
      });
    } catch (err) {
      setError(
        err.code === 'INVALID_RESET_CODE'
          ? 'That code is invalid or has expired. Request a fresh code and try again.'
          : err.message || 'Could not reset the password. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-reset-form">
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {step === 'request' ? (
        <form onSubmit={requestCode} noValidate>
          <p className="auth-reset-note">
            Enter the email linked to your account and we&apos;ll send a 6-digit
            reset code. The code expires after 15 minutes.
          </p>
          <div className={classes.group}>
            <label className={classes.label} htmlFor="reset-email">
              Account Email *
            </label>
            <input
              type="email"
              id="reset-email"
              className={classes.input}
              placeholder="you@example.com"
              required
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <button
            type="submit"
            className={classes.submit}
            style={variant === 'partner' ? { width: '100%', marginTop: '0.75rem', padding: '0.8rem' } : undefined}
            disabled={submitting}
          >
            {submitting ? 'Sending Code…' : 'Send Reset Code'}
          </button>
        </form>
      ) : (
        <form onSubmit={submitReset} noValidate>
          <p className="auth-reset-note">
            {notice || 'If an account exists for that email, a reset code is ready.'}
            {devCode && (
              <>
                {' '}
                Development code:
                <span className="auth-reset-code">{devCode}</span>
              </>
            )}
          </p>
          <div className={classes.group}>
            <label className={classes.label} htmlFor="reset-code">
              6-digit Code *
            </label>
            <input
              type="text"
              id="reset-code"
              className={classes.input}
              placeholder="123456"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(event) => setCode(normalizeResetCode(event.target.value))}
            />
          </div>
          <div className={classes.group}>
            <label className={classes.label} htmlFor="reset-password">
              New Password *
            </label>
            <PasswordField
              id="reset-password"
              className={classes.input}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              minLength={8}
              label="new password"
              showStrength
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <div className={classes.group}>
            <label className={classes.label} htmlFor="reset-confirm-password">
              Confirm New Password *
            </label>
            <PasswordField
              id="reset-confirm-password"
              className={classes.input}
              placeholder="Repeat the new password"
              autoComplete="new-password"
              minLength={8}
              label="password confirmation"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </div>
          <button
            type="submit"
            className={classes.submit}
            style={variant === 'partner' ? { width: '100%', marginTop: '0.75rem', padding: '0.8rem' } : undefined}
            disabled={submitting}
          >
            {submitting ? 'Updating Password…' : 'Reset Password'}
          </button>
          <div className="auth-helper-row" style={{ marginTop: '0.85rem' }}>
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => {
                setStep('request');
                setDevCode('');
                setNotice('');
                setError('');
              }}
            >
              Use a different email
            </button>
          </div>
        </form>
      )}

      <div className="auth-helper-row" style={{ marginTop: step === 'request' ? '0.9rem' : 0 }}>
        <button type="button" className="auth-inline-link" onClick={onCancel}>
          ← Back to sign in
        </button>
      </div>
    </div>
  );
}

// Form: Multi-step password reset UI capturing verification code and new password.
