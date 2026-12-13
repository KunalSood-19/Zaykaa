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

  /**
   * GET|POST /api/payments/callback
   *
   * Razorpay sends redirect-based payments back here. The provider documents a
   * POST for callback URLs but standard redirect flows use a GET, so this
   * forwards both to the customer page as a GET and lets the browser verify.
   */
  callback = (req, res) => {
    const query = req.query && typeof req.query === 'object' ? req.query : {};
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const read = (key) => {
      if (typeof query[key] === 'string' && query[key]) return query[key];
      if (typeof body[key] === 'string' && body[key]) return body[key];
      return '';
    };

    const params = new URLSearchParams();
    const orderId = read('orderId');
    if (orderId) params.set('orderId', orderId);
    for (const key of ['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature']) {
      const value = read(key);
      if (value) params.set(key, value);
    }

    // Failed payments arrive as error[code] / error[description] or as a
    // nested error object, depending on the flow.
    const errorObject = body.error && typeof body.error === 'object' ? body.error : null;
    const description =
      read('error[description]') ||
      read('error_description') ||
      (typeof errorObject?.description === 'string' ? errorObject.description : '');
    const code =
      read('error[code]') ||
      read('error_code') ||
      (typeof errorObject?.code === 'string' ? errorObject.code : '');
    if (description) params.set('error_description', description);
    if (code) params.set('error_code', code);

    const suffix = params.toString();
    return res.redirect(302, `/customer/payment-callback${suffix ? `?${suffix}` : ''}`);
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

  /** POST /api/payments/reconcile */
  reconcile = async (req, res, next) => {
    try {
      const data = await this.service.reconcilePendingRefunds({ limit: req.body?.limit });
      return res.status(200).json({
        success: true,
        data,
        message: 'Refund reconciliation complete',
      });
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

// End of payments.controller.js

// Controller: Coordinates checkout session creation and payment verification responses.
