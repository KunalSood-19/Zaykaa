/**
 * @file payments.controller.js
 * @description HTTP handlers for checkout, verification, refunds and webhooks.
 */
import defaultPaymentService from './payments.service.js';

export class PaymentController {
  /**
   * @param {import('./payments.service.js').PaymentService} [service]
   */
  constructor(service = defaultPaymentService) {
    this.service = service;
  }

  /** GET /api/payments/config */
  config = async (req, res, next) => {
    try {
      return res.status(200).json({ success: true, data: this.service.getConfig() });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/payments/orders/:orderId/intent */
  intent = async (req, res, next) => {
    try {
      const data = await this.service.createIntent(req.params.orderId, req.user);
      return res.status(201).json({ success: true, data, message: 'Payment intent created' });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/payments/orders/:orderId/verify */
  verify = async (req, res, next) => {
    try {
      const data = await this.service.verifyPayment(req.params.orderId, req.user, req.body || {});
      return res.status(200).json({ success: true, data, message: data.message });
    } catch (err) {
      return next(err);
    }
  };

  /** GET /api/payments/orders/:orderId */
  status = async (req, res, next) => {
    try {
      const data = await this.service.getStatus(req.params.orderId, req.user);
      return res.status(200).json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/payments/orders/:orderId/refund */
  refund = async (req, res, next) => {
    try {
      const data = await this.service.refund(req.params.orderId, req.user, req.body || {});
      return res.status(201).json({ success: true, data, message: data.message });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * POST /api/payments/webhook
   * Authenticated by the Razorpay signature, not by a bearer token.
   */
  webhook = async (req, res, next) => {
    try {
      const rawBody = req.rawBody || (req.body ? JSON.stringify(req.body) : '');
      const data = await this.service.handleWebhook({
        rawBody,
        signature: req.get('x-razorpay-signature'),
      });
      return res.status(200).json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultPaymentController = new PaymentController();
export default defaultPaymentController;
