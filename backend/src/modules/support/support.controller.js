/**
 * @file support.controller.js
 * @description HTTP handlers for the support assistant and complaint escalation.
 */
import defaultSupportService from './support.service.js';

export class SupportController {
  /**
   * @param {import('./support.service.js').SupportService} [service]
   */
  constructor(service = defaultSupportService) {
    this.service = service;
  }

  /**
   * Describes the assistant provider and quick replies for the caller's role.
   * GET /api/support/status
   */
  status = async (req, res, next) => {
    try {
      return res.status(200).json({
        success: true,
        data: {
          ...this.service.getStatus(),
          quickReplies: this.service.getQuickReplies(req.user.role),
        },
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Lists the caller's conversations.
   * GET /api/support/conversations
   */
  list = async (req, res, next) => {
    try {
      const conversations = await this.service.listConversations(req.user);
      return res.status(200).json({ success: true, data: { conversations } });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Opens a conversation, optionally anchored to an order.
   * POST /api/support/conversations
   */
  create = async (req, res, next) => {
    try {
      const conversation = await this.service.createConversation(req.user, req.body);
      return res.status(201).json({
        success: true,
        data: conversation,
        message: 'Conversation started',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Reads one owned conversation.
   * GET /api/support/conversations/:id
   */
  get = async (req, res, next) => {
    try {
      const conversation = await this.service.getConversation(req.user, req.params.id);
      return res.status(200).json({ success: true, data: conversation });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Sends a message and returns the assistant reply.
   * POST /api/support/conversations/:id/messages
   */
  send = async (req, res, next) => {
    try {
      const result = await this.service.sendMessage(req.user, req.params.id, req.body);
      return res.status(201).json({
        success: true,
        data: result.conversation,
        reply: result.reply,
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Escalates the conversation into a verified complaint.
   * POST /api/support/conversations/:id/escalate
   */
  escalate = async (req, res, next) => {
    try {
      const result = await this.service.escalate(req.user, req.params.id, req.body);
      return res.status(201).json({
        success: true,
        data: result.conversation,
        complaint: result.complaint,
        message: 'Escalated to a verified complaint',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultSupportController = new SupportController();
export const supportController = defaultSupportController;
export default defaultSupportController;

// End of support.controller.js
