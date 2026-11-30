import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  normalizeResetCode,
  validateResetEmail,
  validateResetSubmission,
  validateNewPassword,
  passwordStrength,
} from '../../frontend/src/lib/passwordReset.js';

const src = (path) => fs.readFile(new URL(`../../frontend/src/${path}`, import.meta.url), 'utf8');

describe('Password Recovery & Auth UI', () => {
  describe('1. Reset input validation (passwordReset.js)', () => {
    test('requires a syntactically valid email', () => {
      assert.match(validateResetEmail(''), /enter the email/i);
      assert.match(validateResetEmail('not-an-email'), /valid email/i);
      assert.equal(validateResetEmail('chef@zaykaa.test'), null);
      assert.equal(validateResetEmail('  chef@zaykaa.test  '), null);
    });

    test('normalises codes to six digits', () => {
      assert.equal(normalizeResetCode('12 34-56'), '123456');
      assert.equal(normalizeResetCode('12345678'), '123456');
      assert.equal(normalizeResetCode('abc'), '');
    });

    test('rejects short passwords and mismatched confirmation', () => {
      assert.match(validateNewPassword('short'), /at least 8/i);
      assert.equal(validateNewPassword('longenough'), null);

      assert.match(
        validateResetSubmission({ code: '123', password: 'longenough', confirmPassword: 'longenough' }),
        /6-digit code/i
      );
      assert.match(
        validateResetSubmission({ code: '123456', password: 'longenough', confirmPassword: 'different' }),
        /do not match/i
      );
      assert.equal(
        validateResetSubmission({
          code: '123456',
          password: 'longenough1',
          confirmPassword: 'longenough1',
        }),
        null
      );
    });

    test('strength meter grows with length and character variety', () => {
      assert.deepEqual(passwordStrength(''), { score: 0, label: '' });
      assert.ok(passwordStrength('short').score <= 1);
      assert.ok(passwordStrength('LongerPass1!').score >= 3);
      assert.equal(passwordStrength('LongerPass1!').label, 'Strong');
    });
  });

  describe('2. Shared auth components', () => {
    test('PasswordField exposes an accessible show/hide control', async () => {
      const field = await src('components/PasswordField.jsx');
      assert.match(field, /aria-label=\{visible \? `Hide \$\{label\}` : `Show \$\{label\}`\}/);
      assert.match(field, /aria-pressed=\{visible\}/);
      assert.match(field, /Caps Lock is on/);
      assert.match(field, /passwordStrength/);
    });

    test('PasswordResetForm talks to the reset endpoints and validates locally', async () => {
      const form = await src('components/PasswordResetForm.jsx');
      assert.match(form, /api\.requestPasswordReset/);
      assert.match(form, /api\.resetPassword/);
      assert.match(form, /validateResetSubmission/);
      assert.match(form, /INVALID_RESET_CODE/);
      assert.match(form, /Development code/);
    });

    test('all three portals wire visibility toggles, reset flow and strength meters', async () => {
      const modals = [
        'apps/customer/components/AuthModal.jsx',
        'apps/restaurant/components/RestaurantAuthModal.jsx',
        'apps/delivery/components/DeliveryAuthModal.jsx',
      ];
      for (const modal of modals) {
        const text = await src(modal);
        assert.match(text, /PasswordField/, `${modal} should use the shared PasswordField`);
        assert.match(text, /PasswordResetForm/, `${modal} should offer password recovery`);
        assert.match(text, /Forgot password\?/, `${modal} should link to recovery`);
        assert.match(text, /showStrength/, `${modal} should show password strength`);
      }
    });

    test('api client exposes both recovery endpoints', async () => {
      const api = await src('lib/api.js');
      assert.match(api, /requestPasswordReset\(email\)/);
      assert.match(api, /'\/api\/auth\/forgot-password'/);
      assert.match(api, /resetPassword\(\{ email, code, password \}\)/);
      assert.match(api, /'\/api\/auth\/reset-password'/);
    });
  });
});
