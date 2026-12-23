process.env.NODE_ENV = 'test';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.WHATSAPP_APP_SECRET = '';
// Flag eksplisit khusus development/test: bila true, webhook tanpa signature diizinkan.
process.env.WHATSAPP_ALLOW_UNSIGNED_WEBHOOK = 'true';

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

let app;
let closeDatabase;

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase } = await import('../src/config/database.js'));
});

after(async () => {
  await closeDatabase();
});

describe('Webhook WhatsApp dengan opt-in eksplisit', () => {
  test('WHATSAPP_ALLOW_UNSIGNED_WEBHOOK=true mengizinkan POST tanpa signature (khusus lokal)', async () => {
    const response = await request(app)
      .post('/api/webhooks/whatsapp')
      .send({ object: 'whatsapp_business_account', entry: [] });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.received, true);
  });
});
