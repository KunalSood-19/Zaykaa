# Support Assistant

The Zaykaa support assistant answers questions inside all four portals. It is
provider-agnostic: the same conversation flow runs with or without an AI key,
and support never goes silent.

## How replies are produced

1. The service builds a safe context from the signed-in account: the latest or
   active order, order status, restaurant name, delivery partner name and a few
   aggregate counts. Emails, phones and addresses are never included.
2. If `SUPPORT_AI_PROVIDER` and `SUPPORT_AI_API_KEY` are configured, the request
   goes to OpenAI or Anthropic with that context.
3. If no key is configured, or the provider errors, the built-in rule-based
   responder answers instead. Its replies are deterministic and grounded in the
   same context.

The UI labels the current mode as **Guided assistant** (rules) or **AI
assistant** (provider). Keys are never returned to the browser.

Out of the box there is **no AI model in use**: the assistant is the deterministic
rules engine. Configure a provider key only if you want an LLM to phrase replies.
In AI mode the provider receives the same minimal context described above — order
status, restaurant name and aggregate counts — never emails, phones or addresses.

### Configuration

```bash
# Optional. Without these the assistant runs on the rules.
SUPPORT_AI_PROVIDER=openai            # or anthropic
SUPPORT_AI_API_KEY=sk-...
SUPPORT_AI_MODEL=gpt-4o-mini         # optional override
SUPPORT_AI_BASE_URL=https://api.openai.com/v1   # optional override
```

## What it will and will not do

- Explains order status, delivery timing, cancellations and account access.
- Explains refund policy but never promises an amount or outcome.
- Acknowledges quality, hygiene and missing-item reports and offers escalation.
- Never invents order facts: if there is no order in context it says so.
- Never suspends anyone and never decides a refund. Those remain human,
  audited decisions.

## Conversations

| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/support/status` | Provider mode and role-based quick replies |
| `GET /api/support/conversations` | The caller's conversations |
| `POST /api/support/conversations` | Start a conversation, optionally `{ orderId }` |
| `GET /api/support/conversations/:id` | Read one owned conversation |
| `POST /api/support/conversations/:id/messages` | Send `{ message }` and get the reply |
| `POST /api/support/conversations/:id/escalate` | File a verified complaint |

Every route requires sign-in. A conversation can only be anchored to an order
the caller actually took part in: customers must own it, restaurants must own
the listing, couriers must be the assigned partner. Conversations are private to
their owner — even an admin cannot read another account's conversation, and
there is no endpoint that enumerates anyone else's chats. History is
append-only: there is no delete route.

Each profile gets its own conversation and its own quick replies. The browser
stores the conversation id under a per-user key, so signing into a different
profile never shows the previous profile's history.

Messages are capped at 1000 characters and a conversation at 120 messages.

## Escalation

Escalation turns chat into evidence instead of a free-floating ticket:

- A conversation must be linked to an order.
- The complaint is filed through the same verified complaint service used by the
  rest of the platform, so order participation and complaint direction rules
  apply.
- The complaint category is inferred from the last message (missing item,
  wrong order, late delivery, food quality, payment) and can be overridden by
  the client.
- A conversation can be escalated once. Further attempts return
  `409 ALREADY_ESCALATED`.
- The conversation records the complaint id and status, and a system message is
  appended to the transcript.

From there the complaint enters the admin queue described in
[moderation.md](./moderation.md).

## UI

`frontend/src/components/SupportWidget.jsx` is mounted in the customer,
restaurant, delivery and admin apps. It is hidden for guests, remembers the
conversation per user across reloads, offers quick replies, shows when a human
handoff is suggested, and renders a filing button that creates the complaint.

Verification:

```bash
cd backend
npm test                       # includes the support API and contract suites
npm run test:support:memory    # browser journey: sign in → ask → escalate
```

<!-- Reference: Details support ticket lifecycle and automated assistant resolution flows -->
