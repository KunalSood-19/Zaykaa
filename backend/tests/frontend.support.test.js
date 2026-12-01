import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Support assistant UI and contracts', () => {
  test('the support widget is mounted on all four portals', async () => {
    for (const app of [
      'frontend/src/apps/customer/CustomerApp.jsx',
      'frontend/src/apps/restaurant/RestaurantApp.jsx',
      'frontend/src/apps/delivery/DeliveryApp.jsx',
      'frontend/src/apps/admin/AdminApp.jsx',
    ]) {
      const source = await read(app);
      assert.match(source, /import SupportWidget, \{ SupportProvider \} from '\.\.\/\.\.\/components\/SupportWidget\.jsx'/);
      assert.match(source, /<SupportProvider>/);
      assert.match(source, /<SupportWidget \/>/);
    }

    for (const entry of ['customer', 'restaurant', 'delivery', 'admin']) {
      const entrySource = await read(`frontend/src/entries/${entry}.jsx`);
      assert.match(entrySource, /import '\.\.\/styles\/support\.css'/);
    }
  });

  test('support opens from a header button, not a floating launcher', async () => {
    for (const layout of [
      'frontend/src/apps/customer/CustomerLayout.jsx',
      'frontend/src/apps/restaurant/RestaurantLayout.jsx',
      'frontend/src/apps/delivery/DeliveryLayout.jsx',
      'frontend/src/apps/admin/AdminLayout.jsx',
    ]) {
      const source = await read(layout);
      assert.match(source, /import \{ SupportButton \} from '\.\.\/\.\.\/components\/SupportWidget\.jsx'/);
      assert.match(source, /<SupportButton \/>/);
    }

    const widget = await read('frontend/src/components/SupportWidget.jsx');
    assert.match(widget, /export function SupportButton/);
    assert.match(widget, /data-support-trigger/);
    assert.doesNotMatch(widget, /support-launcher/);

    const css = await read('frontend/src/styles/support.css');
    assert.match(css, /\.support-header-btn/);
    assert.match(css, /\.support-panel \{[\s\S]*?position: fixed;/);
    assert.doesNotMatch(css, /\.support-launcher/);
  });

  test('the widget hides itself for guests and never shows provider keys', async () => {
    const widget = await read('frontend/src/components/SupportWidget.jsx');
    assert.match(widget, /if \(!isAuthenticated\) return null;/);
    assert.match(widget, /Guided assistant/);
    assert.doesNotMatch(widget, /apiKey/);

    const service = await read('backend/src/modules/support/support.service.js');
    assert.match(service, /provider: this\.aiConfig\.provider/);
    assert.match(service, /configured: this\.aiConfig\.configured/);
    assert.doesNotMatch(service, /apiKey: this\.aiConfig/);
    assert.match(service, /Strictly private/);
    assert.doesNotMatch(service, /user\.role !== 'admin' && String\(conversation\.userId\)/);
  });

  test('the client calls the support endpoints and can escalate', async () => {
    const api = await read('frontend/src/lib/api.js');
    for (const method of [
      'getSupportStatus',
      'getSupportConversations',
      'getSupportConversation',
      'startSupportConversation',
      'sendSupportMessage',
      'escalateSupportConversation',
    ]) {
      assert.ok(api.includes(method), `expected api.${method}`);
    }
    assert.match(api, /\/api\/support\/conversations\/\$\{encodeURIComponent\(conversationId\)\}\/escalate/);
  });

  test('support requires authentication and has no delete route', async () => {
    const routes = await read('backend/src/modules/support/support.routes.js');
    assert.match(routes, /router\.use\(auth\.authenticateToken\)/);
    assert.doesNotMatch(routes, /router\.delete/);
    assert.match(routes, /append-only/);
  });

  test('escalation files a verified complaint and is idempotent per conversation', async () => {
    const service = await read('backend/src/modules/support/support.service.js');
    assert.match(service, /complaintService\.fileComplaint/);
    assert.match(service, /ALREADY_ESCALATED/);
    assert.match(service, /ORDER_REQUIRED/);
    assert.match(service, /SUPPORT_STATUS\.ESCALATED/);
  });

  test('the assistant prefers a provider but always has an offline fallback', async () => {
    const responder = await read('backend/src/modules/support/support.responder.js');
    assert.match(responder, /export function resolveAiConfig/);
    assert.match(responder, /return \{ \.\.\.fallback, source: 'rule-based-fallback' \}/);
    assert.match(responder, /export function ruleBasedReply/);
    assert.match(responder, /can't promise/i);
  });
});
