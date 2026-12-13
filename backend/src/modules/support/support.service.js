/**
 * @file support.service.js
 * @description Grounded support conversations that escalate into verified complaints.
 */
import { generateId } from '../../utils/mongoStore.js';
import defaultSupportRepository from './support.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultDeliveryRepository from '../delivery/delivery.repository.js';
import defaultComplaintService from '../complaints/complaint.service.js';
import {
  generateSupportReply,
  resolveAiConfig,
  ruleBasedReply,
} from './support.responder.js';
import {
  validateConversationCreate,
  validateEscalation,
  validateMessage,
} from './support.validation.js';
import {
  SUPPORT_CONVERSATION_MAX_MESSAGES,
  SUPPORT_HISTORY_WINDOW,
  SUPPORT_INTENTS,
  SUPPORT_STATUS,
  getQuickReplies,
} from '../../constants/support.js';
import { COMPLAINT_STATUS } from '../../constants/moderation.js';

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function summariseOrder(order) {
  if (!order) return null;
  return {
    id: order.id,
    status: order.status,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantName || 'Restaurant',
    deliveryPartnerId: order.deliveryPartnerId || null,
    deliveryPartnerName: order.deliveryPartnerName || null,
    totalPaise: Number(order.pricing?.total) || 0,
    itemCount: Array.isArray(order.items)
      ? order.items.reduce((sum, item) => sum + Number(item.quantity || 1), 0)
      : 0,
    createdAt: order.timestamps?.createdAt || order.createdAt || null,
    deliveredAt: order.timestamps?.deliveredAt || null,
  };
}

function latestOrder(orders) {
  return [...orders].sort((a, b) => {
    const timeA = new Date(a.timestamps?.createdAt || a.createdAt || 0).getTime();
    const timeB = new Date(b.timestamps?.createdAt || b.createdAt || 0).getTime();
    return timeB - timeA;
  })[0] || null;
}

function defaultCategoryForIntent(intent) {
  switch (intent) {
    case SUPPORT_INTENTS.FOOD_QUALITY:
      return 'food-quality';
    case SUPPORT_INTENTS.MISSING_ITEM:
      return 'missing-items';
    case SUPPORT_INTENTS.WRONG_ITEM:
      return 'wrong-order';
    case SUPPORT_INTENTS.LATE_DELIVERY:
      return 'late-delivery';
    case SUPPORT_INTENTS.REFUND:
      return 'payment';
    default:
      return 'other';
  }
}

export class SupportService {
  /**
   * @param {object} [deps]
   */
  constructor({
    supportRepository = defaultSupportRepository,
    orderRepository = defaultOrderRepository,
    restaurantRepository = defaultRestaurantRepository,
    deliveryRepository = defaultDeliveryRepository,
    complaintService = defaultComplaintService,
    responder = generateSupportReply,
    aiConfig = resolveAiConfig(),
  } = {}) {
    this.supportRepository = supportRepository;
    this.orderRepository = orderRepository;
    this.restaurantRepository = restaurantRepository;
    this.deliveryRepository = deliveryRepository;
    this.complaintService = complaintService;
    this.responder = responder;
    this.aiConfig = aiConfig;
  }

  /**
   * Verifies that the caller took part in the order before it is used as context.
   *
   * @param {object} order
   * @param {{ id: string, role: string }} user
   * @returns {Promise<object|null>} The caller's restaurant or delivery profile when relevant.
   */
  async assertParticipant(order, user) {
    if (user.role === 'admin') return null;
    if (user.role === 'customer' && String(order.customerId) === String(user.id)) return null;

    if (user.role === 'restaurant') {
      const restaurant = await this.restaurantRepository.findByOwnerId(user.id);
      if (restaurant && String(order.restaurantId) === String(restaurant.id)) return restaurant;
    }

    if (user.role === 'delivery') {
      const partner = await this.deliveryRepository.findByUserId(user.id);
      if (partner && String(order.deliveryPartnerId) === String(partner.id)) return partner;
    }

    throw httpError(403, 'FORBIDDEN', 'This order is not part of your account');
  }

  /**
   * Builds the safe context the responder may use. No emails, phones or addresses.
   *
   * @param {{ id: string, role: string, name?: string }} user
   * @param {string} [orderId]
   * @returns {Promise<object>}
   */
  async buildContext(user, orderId) {
    const context = { role: user.role, name: user.name || '', stats: {} };

    if (user.role === 'customer') {
      const { orders } = await this.orderRepository.findByCustomerId(user.id, { limit: 50 });
      context.stats = {
        totalOrders: orders.length,
        delivered: orders.filter((order) => order.status === 'Delivered').length,
        cancelled: orders.filter((order) => ['Cancelled', 'Rejected'].includes(order.status)).length,
      };
      const selected = orderId
        ? orders.find((order) => String(order.id) === String(orderId))
        : null;
      const active = orders.find(
        (order) => !['Delivered', 'Cancelled', 'Rejected'].includes(order.status)
      );
      context.order = summariseOrder(selected || latestOrder(orders));
      context.activeOrder = summariseOrder(active);
      return context;
    }

    if (user.role === 'restaurant') {
      const restaurant = await this.restaurantRepository.findByOwnerId(user.id);
      if (restaurant) {
        context.restaurant = {
          id: restaurant.id,
          name: restaurant.name,
          isOpen: restaurant.isOpen !== false,
          rating: Number(restaurant.rating) || 0,
          ratingCount: Number(restaurant.ratingCount) || 0,
        };
        const orders = await this.orderRepository.findByRestaurantId(restaurant.id);
        context.stats = {
          totalOrders: orders.length,
          placed: orders.filter((order) => order.status === 'Placed').length,
          delivered: orders.filter((order) => order.status === 'Delivered').length,
          cancelled: orders.filter((order) => ['Cancelled', 'Rejected'].includes(order.status)).length,
        };
        const selected = orderId
          ? orders.find((order) => String(order.id) === String(orderId))
          : null;
        context.order = summariseOrder(selected || latestOrder(orders));
      }
      return context;
    }

    if (user.role === 'delivery') {
      const partner = await this.deliveryRepository.findByUserId(user.id);
      if (partner) {
        context.stats = {
          totalDeliveries: Number(partner.totalDeliveries) || 0,
          rating: Number(partner.rating) || 0,
          ratingCount: Number(partner.ratingCount) || 0,
        };
        let order = null;
        if (orderId) {
          order = await this.orderRepository.findById(orderId);
        } else if (partner.activeOrderId) {
          order = await this.orderRepository.findById(partner.activeOrderId);
        }
        context.order = summariseOrder(order);
        context.activeOrder = summariseOrder(order);
      }
      return context;
    }

    if (orderId) {
      context.order = summariseOrder(await this.orderRepository.findById(orderId));
    }
    return context;
  }

  /**
   * @param {{ id: string, role: string, name?: string }} user
   * @param {{ orderId?: string, topic?: string }} payload
   * @returns {Promise<object>}
   */
  async createConversation(user, payload = {}) {
    const { valid, errors } = validateConversationCreate(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    let orderId = payload.orderId || null;
    if (orderId) {
      const order = await this.orderRepository.findById(orderId);
      if (!order) throw httpError(404, 'ORDER_NOT_FOUND', 'Order not found');
      await this.assertParticipant(order, user);
    }

    const context = await this.buildContext(user, orderId);
    if (!orderId && context.order?.id) orderId = context.order.id;

    const welcome = ruleBasedReply({ text: 'hello', context });
    const now = new Date().toISOString();

    const conversation = await this.supportRepository.create({
      userId: user.id,
      role: user.role,
      topic: payload.topic || 'other',
      orderId,
      status: SUPPORT_STATUS.OPEN,
      escalationSuggested: false,
      escalation: null,
      messages: [
        {
          id: generateId('msg'),
          role: 'assistant',
          text: welcome.reply,
          intent: SUPPORT_INTENTS.GREETING,
          suggestions: welcome.suggestions,
          source: welcome.source,
          at: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    });

    return this.toView(conversation);
  }

  /**
   * @param {{ id: string, role?: string }} user
   * @param {string} conversationId
   * @param {object} payload
   * @returns {Promise<{ conversation: object, reply: object }>}
   */
  async sendMessage(user, conversationId, payload) {
    const { valid, errors } = validateMessage(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const conversation = await this.getOwnedConversation(user, conversationId);
    if (conversation.status === SUPPORT_STATUS.CLOSED) {
      throw httpError(409, 'CONVERSATION_CLOSED', 'This conversation is closed');
    }
    if ((conversation.messages || []).length >= SUPPORT_CONVERSATION_MAX_MESSAGES) {
      throw httpError(
        409,
        'CONVERSATION_FULL',
        'This conversation is full. Start a new one or escalate to a complaint.'
      );
    }

    const text = payload.message.trim();
    const userMessage = {
      id: generateId('msg'),
      role: 'user',
      text,
      at: new Date().toISOString(),
    };

    const context = await this.buildContext(user, conversation.orderId);
    const history = [...(conversation.messages || []), userMessage].slice(-SUPPORT_HISTORY_WINDOW);
    const result = await this.responder({
      config: this.aiConfig,
      messages: history,
      context,
    });

    const assistantMessage = {
      id: generateId('msg'),
      role: 'assistant',
      text: result.reply,
      intent: result.intent,
      suggestions: result.suggestions || [],
      source: result.source,
      at: new Date().toISOString(),
    };

    const updated = await this.supportRepository.appendMessages(
      conversation.id,
      [userMessage, assistantMessage],
      { escalationSuggested: Boolean(result.escalate) || conversation.escalationSuggested }
    );

    return { conversation: this.toView(updated), reply: assistantMessage };
  }

  /**
   * Files a verified complaint from the conversation and marks it escalated.
   *
   * @param {{ id: string, role: string, name?: string }} user
   * @param {string} conversationId
   * @param {object} [payload]
   * @returns {Promise<{ conversation: object, complaint: object }>}
   */
  async escalate(user, conversationId, payload = {}) {
    const { valid, errors } = validateEscalation(payload, user.role);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const conversation = await this.getOwnedConversation(user, conversationId);
    if (conversation.status === SUPPORT_STATUS.ESCALATED) {
      throw httpError(409, 'ALREADY_ESCALATED', 'This conversation has already been escalated');
    }
    if (conversation.status === SUPPORT_STATUS.CLOSED) {
      throw httpError(409, 'CONVERSATION_CLOSED', 'This conversation is closed');
    }
    if (!conversation.orderId) {
      throw httpError(
        400,
        'ORDER_REQUIRED',
        'A complaint needs an order. Open the order and try again.'
      );
    }

    const order = await this.orderRepository.findById(conversation.orderId);
    if (!order) throw httpError(404, 'ORDER_NOT_FOUND', 'The linked order no longer exists');

    const lastUserMessage = [...(conversation.messages || [])]
      .reverse()
      .find((message) => message.role === 'user');
    const lastIntent = lastUserMessage
      ? ruleBasedReply({ text: lastUserMessage.text, context: {} }).intent
      : SUPPORT_INTENTS.UNKNOWN;

    const subjectType =
      payload.subjectType || (user.role === 'customer' ? 'restaurant' : 'customer');
    const category = payload.category || defaultCategoryForIntent(lastIntent);
    const description =
      (payload.description && payload.description.trim()) ||
      `Escalated from support chat: ${lastUserMessage?.text || 'Customer requested human review.'}`;

    const complaint = await this.complaintService.fileComplaint(user, {
      orderId: conversation.orderId,
      subjectType,
      category,
      severity: payload.severity || 'medium',
      description,
    });

    const now = new Date().toISOString();
    const updated = await this.supportRepository.appendMessages(
      conversation.id,
      [
        {
          id: generateId('msg'),
          role: 'system',
          text: `Escalated to complaint ${complaint.id}. The trust team will review the order record.`,
          intent: SUPPORT_INTENTS.HUMAN,
          at: now,
        },
      ],
      {
        status: SUPPORT_STATUS.ESCALATED,
        escalation: {
          complaintId: complaint.id,
          complaintStatus: complaint.status || COMPLAINT_STATUS.OPEN,
          at: now,
        },
      }
    );

    return { conversation: this.toView(updated), complaint };
  }

  /**
   * @param {{ id: string, role?: string }} user
   * @returns {Promise<Array<object>>}
   */
  async listConversations(user) {
    const rows = await this.supportRepository.findByUserId(user.id);
    return rows.map((row) => this.toView(row));
  }

  /**
   * @param {{ id: string, role?: string }} user
   * @param {string} conversationId
   * @returns {Promise<object>}
   */
  async getConversation(user, conversationId) {
    return this.toView(await this.getOwnedConversation(user, conversationId));
  }

  /**
   * @param {{ id: string, role?: string }} user
   * @param {string} conversationId
   * @returns {Promise<object>}
   */
  async getOwnedConversation(user, conversationId) {
    const conversation = await this.supportRepository.findById(conversationId);
    if (!conversation) {
      throw httpError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    }
    // Strictly private: even an admin cannot read another account's support
    // conversation. There is no admin support inbox and no way to enumerate
    // conversation ids.
    if (String(conversation.userId) !== String(user.id)) {
      throw httpError(403, 'FORBIDDEN', 'This conversation belongs to another account');
    }
    return conversation;
  }

  /**
   * Describes the assistant mode for the UI without leaking keys.
   *
   * @returns {{ provider: string, configured: boolean, reason?: string }}
   */
  getStatus() {
    return {
      provider: this.aiConfig.provider,
      configured: this.aiConfig.configured,
      ...(this.aiConfig.reason ? { reason: this.aiConfig.reason } : {}),
    };
  }

  /**
   * @param {string} role
   * @returns {string[]}
   */
  getQuickReplies(role) {
    return getQuickReplies(role);
  }

  /**
   * @param {object} row
   * @returns {object}
   */
  toView(row) {
    return {
      id: row.id,
      status: row.status,
      topic: row.topic,
      orderId: row.orderId || null,
      escalationSuggested: row.escalationSuggested === true,
      escalation: row.escalation || null,
      messages: Array.isArray(row.messages) ? row.messages : [],
      quickReplies: getQuickReplies(row.role),
      assistant: this.getStatus(),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

const defaultSupportService = new SupportService();
export const supportService = defaultSupportService;
export default defaultSupportService;

// Service: Context-grounded support with a deterministic fallback and complaint escalation.

// End of support.service.js

// Service: Manages support ticket threads, escalation rules, and automated replies.
