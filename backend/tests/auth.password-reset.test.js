import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { JsonStore } from './support/jsonStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_key_for_password_reset_0123456789';
process.env.JWT_EXPIRES_IN = '24h';

describe('Password Reset Flow', () => {
  let tempDir;
  let repository;
  let service;
  let user;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-password-reset-'));
    const store = new JsonStore(tempDir);
    repository = new AuthRepository(store);
    service = new AuthService(repository, new CustomerRepository(store));

    const registered = await service.register({
      name: 'Reset Tester',
      email: 'reset.tester@example.test',
      password: 'OriginalPass123',
      phone: '9876543210',
      role: 'customer',
    });
    user = registered.user;
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  });

  test('unknown emails receive the same generic response without a code', async () => {
    const result = await service.requestPasswordReset({ email: 'nobody@example.test' });
    assert.match(result.message, /If an account exists/);
    assert.equal(result.resetCode, undefined);
  });

  test('registered emails receive a six-digit development code', async () => {
    const result = await service.requestPasswordReset({ email: 'Reset.Tester@Example.Test' });
    assert.match(result.resetCode, /^\d{6}$/);

    const stored = await repository.findById(user.id);
    assert.ok(stored.passwordResetCodeHash);
    assert.notEqual(stored.passwordResetCodeHash, result.resetCode);
    assert.equal(stored.passwordResetAttempts, 0);
    assert.ok(Date.parse(stored.passwordResetExpiresAt) > Date.now());
  });

  test('reset fields never leak through the sanitized user payload', async () => {
    await service.requestPasswordReset({ email: 'reset.tester@example.test' });
    const safe = await service.getMe(user.id);
    for (const field of [
      'passwordHash',
      'passwordResetCodeHash',
      'passwordResetExpiresAt',
      'passwordResetAttempts',
    ]) {
      assert.equal(safe[field], undefined);
    }
  });

  test('rejects an invalid email address', async () => {
    await assert.rejects(
      () => service.requestPasswordReset({ email: 'not-an-email' }),
      (err) => err.code === 'VALIDATION_ERROR' && err.statusCode === 400
    );
  });

  test('rejects a weak replacement password', async () => {
    const { resetCode } = await service.requestPasswordReset({ email: user.email });
    await assert.rejects(
      () => service.resetPassword({ email: user.email, code: resetCode, password: 'short' }),
      (err) => err.code === 'VALIDATION_ERROR'
    );
  });

  test('rejects a wrong code and counts the attempt', async () => {
    const { resetCode } = await service.requestPasswordReset({ email: user.email });
    const wrong = String(Number(resetCode) === 999999 ? 111111 : 999999).padStart(6, '0');

    await assert.rejects(
      () => service.resetPassword({ email: user.email, code: wrong, password: 'NewPass1234' }),
      (err) => err.code === 'INVALID_RESET_CODE'
    );

    const stored = await repository.findById(user.id);
    assert.equal(stored.passwordResetAttempts, 1);
  });

  test('rejects an expired code and clears it', async () => {
    await service.requestPasswordReset({ email: user.email });
    await repository.update(user.id, {
      passwordResetExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });

    await assert.rejects(
      () => service.resetPassword({ email: user.email, code: '123456', password: 'NewPass1234' }),
      (err) => err.code === 'INVALID_RESET_CODE'
    );

    const stored = await repository.findById(user.id);
    assert.equal(stored.passwordResetCodeHash, null);
    assert.equal(stored.passwordResetExpiresAt, null);
  });

  test('five wrong codes invalidate the reset request', async () => {
    const { resetCode } = await service.requestPasswordReset({ email: user.email });
    const wrong = String(Number(resetCode) === 999999 ? 111111 : 999999).padStart(6, '0');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        () => service.resetPassword({ email: user.email, code: wrong, password: 'NewPass1234' }),
        (err) => err.code === 'INVALID_RESET_CODE'
      );
    }

    const stored = await repository.findById(user.id);
    assert.equal(stored.passwordResetCodeHash, null);
    // The correct code no longer works once the request is invalidated.
    await assert.rejects(
      () => service.resetPassword({ email: user.email, code: resetCode, password: 'NewPass1234' }),
      (err) => err.code === 'INVALID_RESET_CODE'
    );
  });

  test('a valid code rotates the password and cannot be reused', async () => {
    const { resetCode } = await service.requestPasswordReset({ email: user.email });
    const result = await service.resetPassword({
      email: user.email,
      code: resetCode,
      password: 'BrandNewPass123',
    });
    assert.match(result.message, /reset successfully/i);

    await assert.rejects(
      () => service.login({ email: user.email, password: 'OriginalPass123' }),
      (err) => err.code === 'UNAUTHORIZED'
    );

    const login = await service.login({ email: user.email, password: 'BrandNewPass123' });
    assert.equal(login.user.email, user.email);

    const stored = await repository.findById(user.id);
    assert.equal(stored.passwordResetCodeHash, null);
    assert.equal(stored.passwordResetAttempts, 0);

    await assert.rejects(
      () => service.resetPassword({ email: user.email, code: resetCode, password: 'AnotherPass123' }),
      (err) => err.code === 'INVALID_RESET_CODE'
    );
  });

  describe('reset code exposure policy', () => {
    const original = { NODE_ENV: process.env.NODE_ENV, PASSWORD_RESET_DEMO: process.env.PASSWORD_RESET_DEMO };

    afterEach(() => {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    test('production hides the code unless the demo flag is on', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.PASSWORD_RESET_DEMO;

      const hidden = await service.requestPasswordReset({ email: user.email });
      assert.equal(hidden.resetCode, undefined);

      process.env.PASSWORD_RESET_DEMO = 'true';
      const shown = await service.requestPasswordReset({ email: user.email });
      assert.match(shown.resetCode, /^\d{6}$/);
    });

    test('non-production always exposes the code for local testing', async () => {
      process.env.NODE_ENV = 'development';
      delete process.env.PASSWORD_RESET_DEMO;

      const result = await service.requestPasswordReset({ email: user.email });
      assert.match(result.resetCode, /^\d{6}$/);
    });
  });
});
