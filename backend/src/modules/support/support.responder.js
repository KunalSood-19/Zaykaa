/**
 * @file support.responder.js
 * @description Provider-agnostic reply generation with a deterministic offline fallback.
 *
 * The rule-based responder always works and needs no credentials. If a supported
 * provider key is configured, the service tries the remote model first and falls
 * back to the rules on any error, so support never goes silent.
 */
import {
  SUPPORT_INTENTS,
  SUPPORT_PROVIDER_MODES,
  SUPPORT_SYSTEM_PROMPT,
} from '../../constants/support.js';

const INTENT_RULES = [
  { intent: SUPPORT_INTENTS.HUMAN, pattern: /\b(human|agent|real person|someone|support team|talk to|speak to|manager)\b/i },
  { intent: SUPPORT_INTENTS.REFUND, pattern: /\b(refund|money back|reimburse|charged twice|overcharg|payment failed|payment issue)\b/i },
  { intent: SUPPORT_INTENTS.MISSING_ITEM, pattern: /\b(missing|not received|incomplete|didn'?t get|did not get|short of)\b/i },
  { intent: SUPPORT_INTENTS.WRONG_ITEM, pattern: /\b(wrong (item|order|dish)|incorrect|not what i ordered|mixed up)\b/i },
  { intent: SUPPORT_INTENTS.CANCEL_ORDER, pattern: /\b(cancel|cancellation|stop the order)\b/i },
  { intent: SUPPORT_INTENTS.FOOD_QUALITY, pattern: /\b(cold|stale|rotten|tasteless|bad food|poor quality|hygiene|unsafe|soggy|burnt)\b/i },
  { intent: SUPPORT_INTENTS.LATE_DELIVERY, pattern: /\b(late|delayed|delay|still waiting|not arrived|taking long|how long|eta)\b/i },
  { intent: SUPPORT_INTENTS.ORDER_STATUS, pattern: /\b(where is my order|order status|track|tracking|my order|status of)\b/i },
  { intent: SUPPORT_INTENTS.ACCOUNT, pattern: /\b(login|log in|password|account|suspend|suspension|appeal|blocked)\b/i },
  { intent: SUPPORT_INTENTS.GREETING, pattern: /^(hi|hello|hey|good (morning|afternoon|evening))\b/i },
  { intent: SUPPORT_INTENTS.THANKS, pattern: /\b(thanks|thank you|appreciate|great help)\b/i },
];

/**
 * Classifies a support message into a known intent.
 *
 * @param {string} text
 * @returns {string}
 */
export function detectIntent(text) {
  const value = String(text || '').trim();
  if (!value) return SUPPORT_INTENTS.UNKNOWN;
  for (const rule of INTENT_RULES) {
    if (rule.pattern.test(value)) return rule.intent;
  }
  return SUPPORT_INTENTS.UNKNOWN;
}

function rupees(paise) {
  return `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', {
    maximumFractionDigits: 0,
  })}`;
}

function orderLine(order) {
  if (!order) return null;
  const partner = order.deliveryPartnerName
    ? ` with ${order.deliveryPartnerName}`
    : '';
  return `Order ${order.id} from ${order.restaurantName || 'the restaurant'}${partner}`;
}

/**
 * Deterministic, context-aware replies. This is the guaranteed fallback and the
 * default when no AI provider is configured.
 *
 * @param {{ text: string, context?: object }} input
 * @returns {{ reply: string, intent: string, suggestions: string[], escalate: boolean, source: string }}
 */
export function ruleBasedReply({ text, context = {} }) {
  const intent = detectIntent(text);
  const { role = 'customer', name, order, activeOrder, restaurant, stats = {} } = context;
  const target = activeOrder || order || null;
  const greeting = name ? `, ${String(name).split(' ')[0]}` : '';

  const reply = (message, escalate = false, suggestions = []) => ({
    reply: message,
    intent,
    suggestions,
    escalate,
    source: 'rule-based',
  });

  switch (intent) {
    case SUPPORT_INTENTS.GREETING:
      return reply(
        `Hi${greeting}. I can help with orders, delivery, payments or your account. What do you need?`,
        false,
        ['Where is my order?', 'I want a refund']
      );

    case SUPPORT_INTENTS.THANKS:
      return reply(`You're welcome${greeting}. Is there anything else I can help with?`);

    case SUPPORT_INTENTS.ORDER_STATUS:
      if (!target) {
        return reply(
          `I can't see an active order on your account. If you ordered as a guest, open the order confirmation link. Otherwise share the order id and I'll check.`,
          false,
          ['My order is late', 'Talk to a human']
        );
      }
      return reply(
        `${orderLine(target)} is currently "${target.status}".${
          target.status === 'Delivered' ? ' It has been delivered.' : ''
        } I can explain the next step for this status.`,
        false,
        ['My order is late', 'Talk to a human']
      );

    case SUPPORT_INTENTS.LATE_DELIVERY:
      if (!target) {
        return reply(
          `I don't see an active order, so there's nothing in transit right now. If an order was just placed, it can take a moment to appear.`,
          false,
          ['Where is my order?', 'Talk to a human']
        );
      }
      if (['Delivered'].includes(target.status)) {
        return reply(
          `${orderLine(target)} shows as delivered. If it hasn't reached you, say so and I'll open a complaint for review.`,
          true,
          ['Open a complaint']
        );
      }
      if (['Cancelled', 'Rejected'].includes(target.status)) {
        return reply(
          `${orderLine(target)} was ${target.status.toLowerCase()}, so it is no longer in transit. Any eligible refund returns to the original payment method.`,
          false,
          ['I want a refund']
        );
      }
      return reply(
        `${orderLine(target)} is "${target.status}". Delivery timing depends on the kitchen and the courier's route. If it stays stuck, I can escalate it for a human to check.`,
        true,
        ['Talk to a human']
      );

    case SUPPORT_INTENTS.REFUND:
      return reply(
        `Refunds are reviewed against the order record. Cancelled or rejected orders are refunded to the original payment method; quality or missing-item claims need a complaint so the evidence can be checked. I can't promise an amount from chat.`,
        true,
        ['Open a complaint', 'Talk to a human']
      );

    case SUPPORT_INTENTS.MISSING_ITEM:
      return reply(
        `Sorry about that. Missing-item claims are verified against the order contents. I can open a complaint on ${
          target ? `order ${target.id}` : 'your latest order'
        } so the team can review it.`,
        true,
        ['Open a complaint']
      );

    case SUPPORT_INTENTS.WRONG_ITEM:
      return reply(
        `That's frustrating. Wrong-item claims are checked against the packed order. I can file a complaint with the details so it is reviewed with evidence.`,
        true,
        ['Open a complaint']
      );

    case SUPPORT_INTENTS.CANCEL_ORDER:
      if (!target) {
        return reply(`I don't see an order to cancel on your account.`);
      }
      if (['Placed', 'Accepted', 'Preparing', 'Ready for Pickup'].includes(target.status)) {
        return reply(
          `${orderLine(target)} is still "${target.status}", so it may be cancellable from the order screen. Cancelling there is the fastest and most reliable path, and any refund due is calculated automatically.`,
          false,
          ['Where is my order?']
        );
      }
      return reply(
        `${orderLine(target)} is already "${target.status}", so it can no longer be cancelled from chat. If something went wrong, I can open a complaint.`,
        true,
        ['Open a complaint']
      );

    case SUPPORT_INTENTS.FOOD_QUALITY:
      return reply(
        `I'm sorry the food wasn't right. Quality and hygiene reports are taken seriously and reviewed with the order record. I can open a complaint so it reaches the trust team.`,
        true,
        ['Open a complaint', 'Talk to a human']
      );

    case SUPPORT_INTENTS.ACCOUNT:
      if (role === 'admin') {
        return reply(
          `Admin accounts are provisioned internally. Suspension policy requires an explicit admin decision with a reason, duration and audit entry.`
        );
      }
      return reply(
        `For sign-in issues, use "Forgot password" on the portal. If your account is suspended, the sign-in response shows the reason, end time and an appeal link. You can still file an appeal and a complaint while suspended.`,
        false,
        ['Talk to a human']
      );

    case SUPPORT_INTENTS.HUMAN:
      return reply(
        `I'll hand this to a human. If it relates to an order, I can also open a verified complaint so the details and evidence are attached.`,
        true,
        ['Open a complaint']
      );

    default: {
      if (role === 'restaurant') {
        return reply(
          `I can help with menu updates, incoming orders, reviews and payouts. Tell me which one you need${
            restaurant?.name ? ` for ${restaurant.name}` : ''
          }.`,
          false,
          ['How do I update my menu?', 'How do reviews work?']
        );
      }
      if (role === 'delivery') {
        return reply(
          `I can help with claiming orders, delivery status and your performance. ${
            stats.totalDeliveries ? `You have completed ${stats.totalDeliveries} deliveries.` : ''
          }`.trim(),
          false,
          ['How do I claim an order?', 'What is my rating?']
        );
      }
      return reply(
        `I can help with order status, late deliveries, missing items, refunds, cancellations and account access. ${
          target ? `${orderLine(target)} is "${target.status}".` : ''
        }`.trim(),
        false,
        ['Where is my order?', 'I want a refund', 'Talk to a human']
      );
    }
  }
}

/**
 * Resolves the configured provider without ever requiring credentials.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ provider: string, configured: boolean, reason?: string, apiKey?: string, model?: string, baseUrl?: string }}
 */
export function resolveAiConfig(env = process.env) {
  const apiKey = String(env.SUPPORT_AI_API_KEY || '').trim();
  const requested = String(env.SUPPORT_AI_PROVIDER || '').trim().toLowerCase();

  if (!apiKey) {
    return {
      provider: SUPPORT_PROVIDER_MODES.RULE_BASED,
      configured: false,
      reason: 'No provider key configured; using the built-in guided assistant.',
    };
  }

  if (![SUPPORT_PROVIDER_MODES.OPENAI, SUPPORT_PROVIDER_MODES.ANTHROPIC].includes(requested)) {
    return {
      provider: SUPPORT_PROVIDER_MODES.RULE_BASED,
      configured: false,
      reason: `Unsupported provider "${requested || 'none'}"; using the built-in guided assistant.`,
    };
  }

  return {
    provider: requested,
    configured: true,
    apiKey,
    model:
      env.SUPPORT_AI_MODEL ||
      (requested === SUPPORT_PROVIDER_MODES.ANTHROPIC ? 'claude-3-5-haiku-latest' : 'gpt-4o-mini'),
    baseUrl:
      env.SUPPORT_AI_BASE_URL ||
      (requested === SUPPORT_PROVIDER_MODES.ANTHROPIC
        ? 'https://api.anthropic.com'
        : 'https://api.openai.com/v1'),
  };
}

function contextPrompt(context = {}) {
  return `Account context:\n${JSON.stringify(
    {
      role: context.role,
      name: context.name,
      order: context.order || null,
      activeOrder: context.activeOrder || null,
      restaurant: context.restaurant || null,
      stats: context.stats || {},
    },
    null,
    2
  )}`;
}

async function callOpenAi(config, messages, context, fetchImpl) {
  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.3,
      max_tokens: 300,
      messages: [
        { role: 'system', content: `${SUPPORT_SYSTEM_PROMPT}\n\n${contextPrompt(context)}` },
        ...messages.map((message) => ({
          role: message.role === 'assistant' ? 'assistant' : 'user',
          content: message.text,
        })),
      ],
    }),
  });

  if (!response.ok) throw new Error(`OpenAI responded ${response.status}`);
  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned no text');
  return text.trim();
}

async function callAnthropic(config, messages, context, fetchImpl) {
  const response = await fetchImpl(`${config.baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 300,
      system: `${SUPPORT_SYSTEM_PROMPT}\n\n${contextPrompt(context)}`,
      messages: messages.map((message) => ({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: message.text,
      })),
    }),
  });

  if (!response.ok) throw new Error(`Anthropic responded ${response.status}`);
  const data = await response.json();
  const text = data?.content?.[0]?.text;
  if (!text) throw new Error('Anthropic returned no text');
  return text.trim();
}

/**
 * Generates a reply, preferring the configured provider and falling back to the
 * deterministic rules on any failure.
 *
 * @param {{ config?: object, messages: Array<{ role: string, text: string }>, context?: object, fetchImpl?: Function }} input
 * @returns {Promise<{ reply: string, intent: string, suggestions: string[], escalate: boolean, source: string }>}
 */
export async function generateSupportReply({
  config = resolveAiConfig(),
  messages = [],
  context = {},
  fetchImpl = globalThis.fetch,
} = {}) {
  const last = messages.filter((message) => message.role === 'user').at(-1);
  const fallback = ruleBasedReply({ text: last?.text || '', context });

  if (!config?.configured || config.provider === SUPPORT_PROVIDER_MODES.RULE_BASED) {
    return fallback;
  }

  try {
    const text =
      config.provider === SUPPORT_PROVIDER_MODES.ANTHROPIC
        ? await callAnthropic(config, messages, context, fetchImpl)
        : await callOpenAi(config, messages, context, fetchImpl);

    return {
      reply: text,
      intent: fallback.intent,
      suggestions: fallback.suggestions,
      escalate: fallback.escalate,
      source: config.provider,
    };
  } catch {
    return { ...fallback, source: 'rule-based-fallback' };
  }
}

// End of support.responder.js
