/**
 * @file rescue.controller.js
 * @description HTTP surface for browsing, reserving and completing rescue meals.
 */
import defaultRescueService from './rescue.service.js';

export class RescueController {
  /**
   * @param {import('./rescue.service.js').RescueService} [service]
   */
  constructor(service = defaultRescueService) {
    this.service = service;
  }

  /** GET /api/rescue/offers */
  listOffers = async (req, res, next) => {
    try {
      const offers = await this.service.listPublicOffers({
        restaurantId: req.query?.restaurantId,
        limit: req.query?.limit,
      });
      return res.status(200).json({
        success: true,
        data: { offers, count: offers.length },
        message: 'Rescue offers retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** GET /api/rescue/offers/:id */
  getOffer = async (req, res, next) => {
    try {
      const offer = await this.service.getPublicOffer(req.params.id);
      return res.status(200).json({
        success: true,
        data: offer,
        message: 'Rescue offer retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/rescue/offers/:id/reserve */
  reserve = async (req, res, next) => {
    try {
      const result = await this.service.reserveOffer(req.params.id, req.user);
      return res.status(201).json({
        success: true,
        data: result,
        message: 'Rescue meal reserved for 10 minutes',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/rescue/offers/:id/confirm */
  confirmPayment = async (req, res, next) => {
    try {
      const result = await this.service.confirmReservationPayment(
        req.params.id,
        req.user?.id
      );
      return res.status(200).json({
        success: true,
        data: result,
        message: 'Rescue pickup confirmed',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/rescue/offers/:id/collect */
  collect = async (req, res, next) => {
    try {
      const offer = await this.service.collectOffer(
        req.params.id,
        req.user?.id,
        req.body?.code
      );
      return res.status(200).json({
        success: true,
        data: offer,
        message: 'Rescue meal handed over',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** GET /api/rescue/mine */
  listMine = async (req, res, next) => {
    try {
      const result = await this.service.listForOwner(req.user?.id);
      return res.status(200).json({
        success: true,
        data: result,
        message: 'Rescue queue retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** PATCH /api/rescue/settings */
  updateSettings = async (req, res, next) => {
    try {
      const settings = await this.service.updateSettings(req.user?.id, req.body || {});
      return res.status(200).json({
        success: true,
        data: settings,
        message: 'Rescue settings updated successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/rescue/offers/:id/confirm-listing */
  confirmListing = async (req, res, next) => {
    try {
      const offer = await this.service.confirmOffer(req.params.id, req.user?.id);
      return res.status(200).json({
        success: true,
        data: offer,
        message: 'Rescue meal listed for 30 minutes',
      });
    } catch (err) {
      return next(err);
    }
  };

  /** POST /api/rescue/offers/:id/withdraw */
  withdraw = async (req, res, next) => {
    try {
      const offer = await this.service.withdrawOffer(req.params.id, req.user?.id);
      return res.status(200).json({
        success: true,
        data: offer,
        message: 'Rescue offer withdrawn',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultRescueController = new RescueController();
export default defaultRescueController;

// Controller: Parses rescue requests and shapes their JSON responses.
