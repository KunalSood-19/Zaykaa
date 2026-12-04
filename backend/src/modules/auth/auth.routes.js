/**
 * @file auth.routes.js
 * @description Express router definitions for public and protected authentication endpoints.
 */
import { Router } from 'express';
import defaultAuthController from './auth.controller.js';
import { authenticateToken } from '../../middleware/auth.middleware.js';
import { authLimiter } from '../../middleware/rateLimit.middleware.js';

const router = Router();

router.post('/register', authLimiter, defaultAuthController.register);
router.post('/login', authLimiter, defaultAuthController.login);
router.post('/forgot-password', authLimiter, defaultAuthController.requestPasswordReset);
router.post('/reset-password', authLimiter, defaultAuthController.resetPassword);
router.get('/me', authenticateToken, defaultAuthController.getMe);

export default router;

// Routes: Public authentication endpoints including registration, login, and session validation.
