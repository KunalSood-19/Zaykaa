/**
 * @file complaint.controller.js
 * @description HTTP handlers for verified complaints.
 */
import defaultComplaintService from './complaint.service.js';

export class ComplaintController {
  /**
   * @param {import('./complaint.service.js').ComplaintService} [service]
   */
  constructor(service = defaultComplaintService) {
    this.service = service;
  }

  /**
   * POST /api/complaints
   */
  create = async (req, res, next) => {
    try {
      const complaint = await this.service.fileComplaint(req.user, req.body);
      return res.status(201).json({
        success: true,
        data: complaint,
        message: 'Complaint filed successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/complaints/me
   */
  mine = async (req, res, next) => {
    try {
      const complaints = await this.service.getMyComplaints(req.user);
      return res.status(200).json({
        success: true,
        data: complaints,
        message: 'Your complaints retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * GET /api/complaints/:id
   */
  getById = async (req, res, next) => {
    try {
      const complaint = await this.service.getComplaint(req.params.id, req.user);
      return res.status(200).json({
        success: true,
        data: complaint,
        message: 'Complaint retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultComplaintController = new ComplaintController();
export const complaintController = defaultComplaintController;
export default defaultComplaintController;

// End of complaint.controller.js

// Controller: Handles complaint intake, status updates, and resolution responses.
