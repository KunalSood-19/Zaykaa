/**
 * @file auth.routes.js
 * @description Express router definitions for public and protected authentication endpoints.
 */
import { Router } from 'express';
import defaultAuthController from './auth.controller.js';
import { authenticateToken } from '../../middleware/auth.middleware.js';

const router = Router();

// Single-process deployment: one fixed window shared by the credential endpoints.
const attempts = new Map();
let resetAt = 0;
function limitAttempts(req, res, next) {
  const now = Date.now();
  if (now >= resetAt) {
    attempts.clear();
    resetAt = now + 60000;
  }
  const count = attempts.get(req.ip) || 0;
  if (count >= 30) {
    res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
    return res.status(429).json({ success: false, error: {
      code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Try again in a minute.',
    } });
  }
  attempts.set(req.ip, count + 1);
  next();
}
router.post('/register', limitAttempts, defaultAuthController.register);
router.post('/login', limitAttempts, defaultAuthController.login);
router.post('/forgot-password', limitAttempts, defaultAuthController.requestPasswordReset);
router.post('/reset-password', limitAttempts, defaultAuthController.resetPassword);
router.get('/me', authenticateToken, defaultAuthController.getMe);

export default router;

// Routes: Public authentication endpoints including registration, login, and session validation.
