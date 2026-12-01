import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Admin console UI', () => {
  test('the admin portal has a login-only shell with no registration path', async () => {
    const modal = await read('frontend/src/apps/admin/AdminAuthModal.jsx');
    assert.match(modal, /Admin sign-in only/);
    assert.match(modal, /There is deliberately no registration tab/);
    assert.doesNotMatch(modal, /register\(/);
    assert.doesNotMatch(modal, /role: 'admin'/);

    const app = await read('frontend/src/apps/admin/AdminApp.jsx');
    assert.match(app, /role === 'admin'/);
    assert.match(app, /path="\/complaints"/);
    assert.match(app, /path="\/subjects"/);
    assert.match(app, /path="\/appeals"/);
    assert.match(app, /path="\/audit"/);
  });

  test('the admin console is a real build entry served by Express', async () => {
    const vite = await read('frontend/vite.config.js');
    assert.match(vite, /admin: resolve\(import\.meta\.dirname, 'admin\.html'\)/);

    const html = await read('frontend/admin.html');
    assert.match(html, /noindex/);
    assert.match(html, /src="\/src\/entries\/admin\.jsx"/);

    const server = await read('backend/src/app.js');
    assert.match(server, /admin: 'admin\.html'/);
    assert.match(server, /customer\|restaurant\|delivery\|admin/);
  });

  test('suspension and appeal actions call the guarded admin endpoints', async () => {
    const api = await read('frontend/src/lib/api.js');
    for (const method of [
      'getAdminOverview',
      'getAdminComplaints',
      'updateAdminComplaint',
      'getAdminDossier',
      'createAdminSuspension',
      'liftAdminSuspension',
      'getAdminAppeals',
      'decideAdminAppeal',
      'getAdminAuditLogs',
      'getMyAppeal',
      'submitAppeal',
    ]) {
      assert.ok(api.includes(method), `expected api.${method}`);
    }
  });

  test('the dossier shows evidence and never suspends automatically', async () => {
    const page = await read('frontend/src/apps/admin/pages/AdminSubjectsPage.jsx');
    assert.match(page, /blended rating/);
    assert.match(page, /No automatic action is ever taken/);
    assert.match(page, /Issue a suspension/);
    assert.match(page, /Reason \(shown to the account\)/);
    assert.match(page, /durationDays/);
    assert.match(page, /Suspend account/);

    const service = await read('backend/src/modules/suspensions/suspension.service.js');
    assert.match(service, /automaticAction: false/);
    assert.match(service, /requiresAdminReview: true/);
  });

  test('admin routes are guarded by authentication and the admin role', async () => {
    const routes = await read('backend/src/modules/admin/admin.routes.js');
    assert.match(routes, /router\.use\(auth\.authenticateToken, auth\.authorizeRoles\('admin'\)\)/);

    const middleware = await read('backend/src/middleware/auth.middleware.js');
    assert.match(middleware, /isSuspensionActive/);
    assert.match(middleware, /ACCOUNT_SUSPENDED/);
    assert.match(middleware, /\/api\/appeals/);
  });

  test('the landing page primary buttons override the inherited link colour', async () => {
    const css = await read('frontend/src/styles/landing.css');
    assert.match(css, /\.landing-page \.landing-btn-primary \{[\s\S]*?color: #fff;/);
    assert.match(css, /\.landing-page \.landing-btn-light \{[\s\S]*?color: var\(--landing-green\);/);
  });
});
