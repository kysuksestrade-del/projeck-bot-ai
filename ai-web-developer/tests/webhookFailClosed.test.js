process.env.NODE_ENV = 'test';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_ALLOW_UNSIGNED_WEBHOOK = '';

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

let app;
let closeDatabase;
let query;

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase, query } = await import('../src/config/database.js'));
});

after(async () => {
  await closeDatabase();
});

describe('Keamanan webhook WhatsApp (fail-closed)', () => {
  test('tanpa WHATSAPP_APP_SECRET, POST webhook ditolak 503 dan tidak menyimpan data', async () => {
    const forgedPhone = `62899${String(Date.now()).slice(-8)}`;
    const forgedMessageId = `wamid.forged.${Date.now()}`;
    const response = await request(app)
      .post('/api/webhooks/whatsapp')
      .send({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                value: {
                  contacts: [{ profile: { name: 'Penyusup' }, wa_id: forgedPhone }],
                  messages: [
                    {
                      from: forgedPhone,
                      id: forgedMessageId,
                      timestamp: '1700000000',
                      type: 'text',
                      text: { body: 'Halo, tolong buatkan website.' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 503);
    const clients = await query('SELECT id FROM clients WHERE wa_phone = ?', [forgedPhone]);
    const messages = await query('SELECT id FROM messages WHERE wa_message_id = ?', [forgedMessageId]);
    assert.equal(clients.length, 0);
    assert.equal(messages.length, 0);
  });
});
