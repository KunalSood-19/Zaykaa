/**
 * @file appeal.controller.js
 * @description HTTP handlers for a suspended user's own appeal path.
 */
import defaultSuspensionService from './suspension.service.js';

export class AppealController {
  /**
   * @param {import('./suspension.service.js').SuspensionService} [service]
   */
  constructor(service = defaultSuspensionService) {
    this.service = service;
  }

  /**
   * GET /api/appeals/me
   */
  mine = async (req, res, next) => {
    try {
      const suspension = await this.service.getMySuspension(req.user);
      return res.status(200).json({
        success: true,
        data: suspension,
        message: suspension ? 'Suspension retrieved successfully' : 'No suspension on this account',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/appeals
   */
  create = async (req, res, next) => {
    try {
      const suspension = await this.service.submitAppeal(req.user, req.body);
      return res.status(201).json({
        success: true,
        data: suspension,
        message: 'Appeal submitted successfully',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultAppealController = new AppealController();
export const appealController = defaultAppealController;
export default defaultAppealController;

// End of appeal.controller.js
