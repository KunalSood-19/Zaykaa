/**
 * @file support.js
 * @description Canonical definitions for the support assistant and its escalation path.
 */

export const SUPPORT_STATUS = Object.freeze({
  OPEN: 'open',
  ESCALATED: 'escalated',
  CLOSED: 'closed',
});

export const SUPPORT_TOPICS = Object.freeze([
  'order',
  'delivery',
  'payment',
  'account',
  'quality',
  'other',
]);

export const SUPPORT_INTENTS = Object.freeze({
  GREETING: 'greeting',
  THANKS: 'thanks',
  ORDER_STATUS: 'order_status',
  LATE_DELIVERY: 'late_delivery',
  REFUND: 'refund',
  MISSING_ITEM: 'missing_item',
  WRONG_ITEM: 'wrong_item',
  CANCEL_ORDER: 'cancel_order',
  FOOD_QUALITY: 'food_quality',
  ACCOUNT: 'account',
  HUMAN: 'human',
  UNKNOWN: 'unknown',
});

export const SUPPORT_MESSAGE_MAX_LENGTH = 1000;
export const SUPPORT_CONVERSATION_MAX_MESSAGES = 120;
export const SUPPORT_HISTORY_WINDOW = 12;

/** Quick replies shown under the composer, tailored to the signed-in role. */
export const SUPPORT_QUICK_REPLIES = Object.freeze({
  customer: Object.freeze([
    'Where is my order?',
    'My order is late',
    'An item is missing',
    'I want a refund',
    'Talk to a human',
  ]),
  restaurant: Object.freeze([
    'How do I update my menu?',
    'How do reviews work?',
    'An order was cancelled',
    'Talk to a human',
  ]),
  delivery: Object.freeze([
    'How do I claim an order?',
    'What is my rating?',
    'A customer complaint was filed',
    'Talk to a human',
  ]),
  admin: Object.freeze([
    'How does suspension policy work?',
    'Where is the audit log?',
  ]),
});

/**
 * Returns the quick replies for a role.
 *
 * @param {string} role
 * @returns {string[]}
 */
export function getQuickReplies(role) {
  return [...(SUPPORT_QUICK_REPLIES[role] || SUPPORT_QUICK_REPLIES.customer)];
}

/** Provider modes. The default needs no key and always works offline. */
export const SUPPORT_PROVIDER_MODES = Object.freeze({
  RULE_BASED: 'rule-based',
  OPENAI: 'openai',
  ANTHROPIC: 'anthropic',
});

export const SUPPORT_SYSTEM_PROMPT = [
  'You are Zaykaa Support, a concise food-delivery assistant.',
  'Use only the order context provided. Never invent order facts.',
  'Never promise a refund or suspension outcome; explain the policy and offer escalation.',
  'If the user is upset, acknowledge it briefly and offer a human handoff.',
  'Keep replies under 90 words and use plain language.',
].join(' ');

// End of support.js
