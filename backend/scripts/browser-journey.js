// Runs against a private server and empty JSON store. Only UI controls mutate data.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const dir = await mkdtemp(path.join(os.tmpdir(), 'zaykaa-browser-'));
process.env.ZAYKAA_DATA_DIR = dir;
process.env.JWT_SECRET = randomUUID();
const { default: app } = await import('../src/app.js');
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const errors = new Set();
  const pages = {};
  for (const role of ['restaurant', 'delivery', 'customer']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    pages[role] = page;
    page.setDefaultTimeout(22000);
    page.on('dialog', dialog => dialog.accept());
    page.on('pageerror', err => errors.add(`${role}: ${err.message}`));
    page.on('console', msg => {
      if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource:')) {
        errors.add(`${role}: ${msg.text()}`);
      }
    });
    page.on('requestfailed', req => {
      if (req.url().startsWith(origin) && req.failure()?.errorText !== 'net::ERR_ABORTED') {
        errors.add(`${role}: ${req.failure()?.errorText} ${new URL(req.url()).pathname}`);
      }
    });
    page.on('response', res => {
      const url = new URL(res.url());
      if (url.origin === origin && res.status() >= 400 &&
          !(res.status() === 404 && ['/api/restaurants/mine', '/api/partners/me'].includes(url.pathname))) {
        errors.add(`${role}: ${res.status()} ${url.pathname}`);
      }
    });
  }
  const {restaurant:r, delivery:d, customer:c} = pages;
  const fill = async (page, fields) => {
    for (const [id, value] of Object.entries(fields)) await page.locator('#'+id).fill(value);
  };
  const register = async (role, page) => {
    await page.goto(`${origin}/${role}/`, {waitUntil:'domcontentloaded'});
    const customer = role === 'customer';
    if (customer) await page.click('#user-profile-badge');
    await page.click(customer ? '#auth-tab-register' : role === 'restaurant' ? '[data-auth-tab="register"]' : '#tab-register');
    const prefix = customer ? 'register-' : 'reg-';
    for (const [key, val] of Object.entries({name:'Journey '+role,email:`${role}@example.test`,phone:'9876543210',password:randomUUID()})) {
      await page.locator('#'+prefix+key).fill(val);
    }
    await page.click(customer ? '#register-submit-btn' : `#${role==='delivery'?'delivery':'auth'}-register-form button[type=submit]`);
  };
  await Promise.all([register('restaurant',r),register('delivery',d)]);
  await fill(r, {'onboard-name':'Journey Kitchen','onboard-cuisines':'Indian','onboard-street':'10 Market Road','onboard-city':'Bengaluru','onboard-pincode':'560001','onboard-phone':'9876543210'});
  await r.click('#restaurant-create-form button[type=submit]');
  await r.waitForSelector('#edit-name');
  await r.click('#nav-menu');
  await r.click('#btn-open-add-menu');
  await fill(r, {'item-name':'Journey Thali','item-price':'195.50'});
  await r.click('#menu-item-form button[type=submit]');
  await r.getByText('Journey Thali',{exact:true}).waitFor();
  await r.click('#nav-orders');
  await d.selectOption('#onboard-vehicle','Bicycle');
  await d.click('#partner-onboarding-form button[type=submit]');
  await d.waitForSelector('#partner-update-form');
  await d.click('#duty-toggle');
  await d.click('#nav-available');
  await register('customer',c);
  await c.locator('.restaurant-card').filter({hasText:'Journey Kitchen'}).click();
  await c.click('.btn-add-item');
  await c.click('#modal-close-btn');
  await c.click('#nav-cart-btn');
  await c.click('#cart-checkout-btn');
  await fill(c,{'address-street':'20 Market Road','address-city':'Bengaluru','address-pincode':'560001'});
  await c.click('#checkout-submit-btn');
  await c.click('#confirmation-track-btn');
  const status = s => c.locator('#details-status-badge').getByText(s,{exact:true}).waitFor();
  await status('Placed');
  const advance = s => r.click(`[data-target-status="${s}"]`);
  await advance('Accepted');
  await d.click('.btn-claim-order');
  await advance('Preparing');
  await advance('Ready for Pickup');
  await status('Ready for Pickup');
  await d.click('#btn-action-pickup');
  await d.click('#btn-action-out');
  await d.click('#btn-action-deliver');
  await status('Delivered');
  const rows = async name => JSON.parse(await readFile(path.join(dir,name+'.json'),'utf8'));
  const orders = await rows('orders');
  assert.equal(orders.length,1);
  const [order] = orders;
  assert.equal(order.status,'Delivered');
  assert.equal(order.pricing.total,24528);
  const [partner] = await rows('delivery_partners');
  assert.equal(order.deliveryPartnerId,partner.id);
  assert.equal(partner.activeOrderId,null);
  assert.equal(partner.totalDeliveries,1);
  assert.deepEqual([...errors],[]);
  console.log('PASS: three UI registrations, onboarding, menu, checkout, claim, delivery, automatic tracking and persisted totals.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(dir,{recursive:true,force:true});
}
