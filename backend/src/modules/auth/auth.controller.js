/**
 * @file auth.controller.js
 * @description Controller actions for user registration, credential authentication, and profile retrieval.
 */
import defaultAuthService from './auth.service.js';

export class AuthController {
  /**
   * @param {import('./auth.service.js').AuthService} [service]
   */
  constructor(service = defaultAuthService) {
    this.service = service;
  }

  /**
   * Handles user registration.
   * POST /api/auth/register
   */
  register = async (req, res, next) => {
    try {
      const result = await this.service.register(req.body);
      return res.status(201).json({
        success: true,
        data: result,
        message: 'Registration successful',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Handles user login.
   * POST /api/auth/login
   */
  login = async (req, res, next) => {
    try {
      const result = await this.service.login(req.body);
      return res.status(200).json({
        success: true,
        data: result,
        message: 'Login successful',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Starts a password reset for the supplied email.
   * POST /api/auth/forgot-password
   */
  requestPasswordReset = async (req, res, next) => {
    try {
      const result = await this.service.requestPasswordReset(req.body);
      return res.status(200).json({
        success: true,
        data: result,
        message: result.message,
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Completes a password reset with the emailed code.
   * POST /api/auth/reset-password
   */
  resetPassword = async (req, res, next) => {
    try {
      const result = await this.service.resetPassword(req.body);
      return res.status(200).json({
        success: true,
        data: result,
        message: result.message,
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Retrieves profile of authenticated user.
   * GET /api/auth/me
   */
  getMe = async (req, res, next) => {
    try {
      return res.status(200).json({
        success: true,
        data: {
          user: req.user,
        },
        message: 'Profile retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultAuthController = new AuthController();
export default defaultAuthController;

// Controller: Standardized auth handlers formatting responses with ApiResponse wrappers.
