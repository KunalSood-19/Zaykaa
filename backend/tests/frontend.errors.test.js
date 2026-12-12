import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Frontend error surfaces', () => {
  test('the API client replaces proxy HTML with a short message', async () => {
    const api = await read('frontend/src/lib/api.js');
    assert.match(api, /HTTP_STATUS_MESSAGES/);
    assert.match(api, /looksLikeHtml/);
    assert.match(api, /extractErrorMessage\(json, response\.status\)/);
    assert.doesNotMatch(api, /json = \{ success: response\.ok, message: text \}/);
  });

  test('the restaurant modal offers a retry after a failed menu load', async () => {
    const modal = await read('frontend/src/apps/customer/components/RestaurantModal.jsx');
    assert.match(modal, /retryKey/);
    assert.match(modal, />\s*Try again\s*</);
  });
});
