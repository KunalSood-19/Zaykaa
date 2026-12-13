/**
 * @file admin.controller.js
 * @description HTTP handlers for the admin control centre.
 */
import defaultAdminService from './admin.service.js';

export class AdminController {
  /**
   * @param {import('./admin.service.js').AdminService} [service]
   */
  constructor(service = defaultAdminService) {
    this.service = service;
  }

  /**
   * GET /api/admin/overview
   */
  overview = async (req, res, next) => {
    try {
      const data = await this.service.getOverview();
      return res.status(200).json({ success: true, data, message: 'Overview retrieved' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/users
   */
  users = async (req, res, next) => {
    try {
      const { role, search, page, limit } = req.query;
      const result = await this.service.listUsers({ role, search, page, limit });
      return res.status(200).json({
        success: true,
        data: result.users,
        meta: result.meta,
        message: 'Users retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/subjects
   */
  subjects = async (req, res, next) => {
    try {
      const { type, search } = req.query;
      const data = await this.service.listSubjects({ type, search });
      return res.status(200).json({ success: true, data, message: 'Subjects retrieved' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/dossier/:subjectType/:subjectId
   */
  dossier = async (req, res, next) => {
    try {
      const data = await this.service.getDossier(req.params.subjectType, req.params.subjectId);
      return res.status(200).json({ success: true, data, message: 'Trust dossier retrieved' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/complaints
   */
  complaints = async (req, res, next) => {
    try {
      const { status, subjectType, subjectId, severity, page, limit } = req.query;
      const result = await this.service.listComplaints({
        status,
        subjectType,
        subjectId,
        severity,
        page,
        limit,
      });
      return res.status(200).json({
        success: true,
        data: result.complaints,
        meta: result.meta,
        message: 'Complaints retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * PATCH /api/admin/complaints/:id
   */
  updateComplaint = async (req, res, next) => {
    try {
      const data = await this.service.updateComplaint(req.params.id, req.user, req.body);
      return res.status(200).json({ success: true, data, message: 'Complaint updated' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/suspensions
   */
  suspensions = async (req, res, next) => {
    try {
      const { status, subjectType, subjectId, page, limit } = req.query;
      const result = await this.service.listSuspensions({
        status,
        subjectType,
        subjectId,
        page,
        limit,
      });
      return res.status(200).json({
        success: true,
        data: result.suspensions,
        meta: result.meta,
        message: 'Suspensions retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/admin/suspensions
   */
  createSuspension = async (req, res, next) => {
    try {
      const data = await this.service.createSuspension(req.user, req.body);
      return res.status(201).json({ success: true, data, message: 'Suspension created' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/admin/suspensions/:id/lift
   */
  liftSuspension = async (req, res, next) => {
    try {
      const data = await this.service.liftSuspension(req.params.id, req.user, req.body);
      return res.status(200).json({ success: true, data, message: 'Suspension lifted' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/appeals
   */
  appeals = async (req, res, next) => {
    try {
      const { status, page, limit } = req.query;
      const result = await this.service.listAppeals({ status, page, limit });
      return res.status(200).json({
        success: true,
        data: result.appeals,
        meta: result.meta,
        message: 'Appeals retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/admin/appeals/:appealId/decision
   */
  decideAppeal = async (req, res, next) => {
    try {
      const data = await this.service.decideAppeal(
        req.params.appealId,
        req.user,
        req.body
      );
      return res.status(200).json({ success: true, data, message: 'Appeal decided' });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/payment-orders
   */
  paymentOrders = async (req, res, next) => {
    try {
      const { status, search, page, limit } = req.query;
      const result = await this.service.listPaymentOrders({ status, search, page, limit });
      return res.status(200).json({
        success: true,
        data: result.orders,
        meta: result.meta,
        message: 'Payment orders retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/delivery/board
   */
  deliveryBoard = async (req, res, next) => {
    try {
      const data = await this.service.getDeliveryBoard();
      return res.status(200).json({
        success: true,
        data,
        message: 'Delivery board retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/delivery/orders/:orderId/suggestions
   */
  deliverySuggestions = async (req, res, next) => {
    try {
      const data = await this.service.getAssignmentSuggestions(req.params.orderId);
      return res.status(200).json({
        success: true,
        data,
        message: 'Assignment suggestions retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/admin/delivery/orders/:orderId/assign
   */
  assignDelivery = async (req, res, next) => {
    try {
      const { partnerId, reason } = req.body || {};
      const data = await this.service.assignDeliveryPartner(req.params.orderId, partnerId, {
        reason,
        actor: req.user,
      });
      return res.status(200).json({
        success: true,
        data,
        message: 'Delivery partner assigned',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/admin/audit-logs
   */
  auditLogs = async (req, res, next) => {
    try {
      const { targetType, targetId, action, page, limit } = req.query;
      const result = await this.service.listAuditLogs({
        targetType,
        targetId,
        action,
        page,
        limit,
      });
      return res.status(200).json({
        success: true,
        data: result.logs,
        meta: result.meta,
        message: 'Audit logs retrieved',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultAdminController = new AdminController();
export const adminController = defaultAdminController;
export default defaultAdminController;

// End of admin.controller.js

// Controller: Processes administrative governance requests and formats standardized API responses.
