process.env.NODE_ENV = 'test';
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = 'test-webhook-secret';
process.env.WHATSAPP_ALLOW_UNSIGNED_WEBHOOK = 'false';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';
// Test ini fokus pada webhook/pesan; auto-build dari chat diuji di autoBuildFlow.test.js.
process.env.AUTO_BUILD_FROM_CHAT = 'false';

import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createCleanupTracker, pollUntil, uniqueDigits, uniqueSuffix } from './support/helpers.js';

const WEBHOOK_SECRET = 'test-webhook-secret';

let app;
let closeDatabase;
let query;
let config;
let tracker;
let auth;
const phone = uniqueDigits('62893', 8);
const waMessageId = `wamid.test.${uniqueSuffix()}`;
let clientId;
let conversationId;

function signWebhookBody(rawBody, secret = WEBHOOK_SECRET) {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

function postWebhook(payload) {
  const rawBody = JSON.stringify(payload);
  return request(app)
    .post('/api/webhooks/whatsapp')
    .set('Content-Type', 'application/json')
    .set('x-hub-signature-256', signWebhookBody(rawBody))
    .send(rawBody);
}

function buildWebhookPayload({ messages = [], statuses = [], contacts = [] }) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1234567890',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '628111111111', phone_number_id: '111222333' },
              contacts,
              messages,
              statuses,
            },
          },
        ],
      },
    ],
  };
}

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase, query } = await import('../src/config/database.js'));
  ({ default: config } = await import('../src/config/env.js'));
  tracker = createCleanupTracker();
  auth = (req) => req.set('x-admin-key', config.adminApiKey);
});

after(async () => {
  try {
    if (tracker) await tracker.cleanup({ query, projectsDir: config.projectsDir });
  } finally {
    await closeDatabase();
  }
});

describe('Webhook WhatsApp Cloud API', () => {
  test('GET verifikasi: token benar mengembalikan challenge (200)', async () => {
    const response = await request(app).get('/api/webhooks/whatsapp').query({
      'hub.mode': 'subscribe',
      'hub.verify_token': config.whatsapp.verifyToken,
      'hub.challenge': 'challenge-abc-123',
    });

    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/plain/);
    assert.equal(response.text, 'challenge-abc-123');
  });

  test('GET verifikasi: token salah ditolak 403', async () => {
    const response = await request(app).get('/api/webhooks/whatsapp').query({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'token-salah',
      'hub.challenge': 'challenge-abc-123',
    });

    assert.equal(response.status, 403);
    assert.equal(response.body.success, false);
  });

  test('GET verifikasi: tanpa parameter ditolak 403', async () => {
    const response = await request(app).get('/api/webhooks/whatsapp');
    assert.equal(response.status, 403);
  });

  test('POST tanpa signature X-Hub-Signature-256 ditolak 401', async () => {
    const response = await request(app)
      .post('/api/webhooks/whatsapp')
      .send({ object: 'whatsapp_business_account', entry: [] });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 401);
  });

  test('POST dengan signature salah ditolak 401', async () => {
    const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    const response = await request(app)
      .post('/api/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', signWebhookBody(rawBody, 'secret-salah'))
      .send(rawBody);

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
  });

  test('POST payload kosong / tanpa pesan dibalas 200', async () => {
    const response = await postWebhook({ object: 'whatsapp_business_account', entry: [] });

    assert.equal(response.status, 200);
    assert.equal(response.body.received, true);
    assert.deepEqual(response.body.data.accepted, []);
    assert.equal(response.body.data.duplicates, 0);
  });

  test('POST pesan teks masuk: disimpan, diproses agen, dan dibalas (dry-run)', async () => {
    const payload = buildWebhookPayload({
      contacts: [{ profile: { name: 'Bu Webhook' }, wa_id: phone }],
      messages: [
        {
          from: phone,
          id: waMessageId,
          timestamp: '1700000000',
          type: 'text',
          text: { body: 'Halo, saya ingin membuat website company profile untuk toko bunga saya.' },
        },
      ],
    });

    const response = await postWebhook(payload);
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.accepted.length, 1);

    const job = response.body.data.accepted[0];
    clientId = job.clientId;
    conversationId = job.conversationId;
    tracker.trackClient(clientId);

    // Agen memproses pesan di background (setImmediate); tunggu balasan keluar tersimpan.
    const conversation = await pollUntil(async () => {
      const res = await auth(request(app).get(`/api/conversations/${conversationId}`));
      if (res.status !== 200) return null;
      const messages = res.body.data.messages || [];
      return messages.some((message) => message.direction === 'outbound') ? res.body.data : null;
    }, { label: 'balasan agen untuk pesan webhook' });

    const inbound = conversation.messages.find((message) => message.direction === 'inbound');
    const outbound = conversation.messages.find((message) => message.direction === 'outbound');
    assert.equal(inbound.content, 'Halo, saya ingin membuat website company profile untuk toko bunga saya.');
    assert.equal(inbound.status, 'received');
    assert.equal(inbound.wa_message_id, waMessageId);
    assert.equal(outbound.sender_type, 'ai');
    assert.ok(outbound.content.length > 10);
    assert.equal(outbound.status, 'queued', 'Mode dry-run menyimpan balasan sebagai queued (belum terkirim ke Meta)');

    const client = await query('SELECT * FROM clients WHERE id = ?', [clientId]);
    assert.equal(client.length, 1);
    assert.equal(Number(client[0].id), Number(clientId));
    assert.equal(client[0].status, 'active');

    const requests = await pollUntil(async () => {
      const rows = await query('SELECT * FROM project_requests WHERE client_id = ?', [clientId]);
      return rows.length ? rows : null;
    }, { label: 'permintaan proyek tercatat dari pesan webhook' });
    assert.equal(requests[0].source, 'whatsapp');
    assert.equal(requests[0].category, 'new_project');
    assert.ok(requests[0].request_text.includes('website company profile'));
  });

  test('POST pesan duplikat (wa_message_id sama) diabaikan', async () => {
    const payload = buildWebhookPayload({
      contacts: [{ profile: { name: 'Bu Webhook' }, wa_id: phone }],
      messages: [
        {
          from: phone,
          id: waMessageId,
          timestamp: '1700000000',
          type: 'text',
          text: { body: 'Halo, saya ingin membuat website company profile untuk toko bunga saya.' },
        },
      ],
    });

    const response = await postWebhook(payload);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.accepted.length, 0);
    assert.equal(response.body.data.duplicates, 1);

    const messages = await query('SELECT COUNT(*) AS total FROM messages WHERE wa_message_id = ?', [waMessageId]);
    assert.equal(Number(messages[0].total), 1);
  });

  test('POST status update memperbarui status pesan keluar', async () => {
    const outbound = await query(
      "SELECT id, wa_message_id FROM messages WHERE conversation_id = ? AND direction = 'outbound' ORDER BY id DESC LIMIT 1",
      [conversationId],
    );
    assert.equal(outbound.length, 1);

    // Pada mode dry-run tidak ada wa_message_id dari Meta; simulasikan ID pesan keluar agar status update dapat diuji.
    const simulatedWaId = `wamid.out.${uniqueSuffix()}`;
    await query('UPDATE messages SET wa_message_id = ?, status = ? WHERE id = ?', [simulatedWaId, 'sent', outbound[0].id]);

    const payload = buildWebhookPayload({
      statuses: [{ id: simulatedWaId, status: 'delivered', recipient_id: phone }],
    });
    const response = await postWebhook(payload);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.statusUpdates, 1);

    const updated = await query('SELECT status FROM messages WHERE id = ?', [outbound[0].id]);
    assert.equal(updated[0].status, 'delivered');

    const readPayload = buildWebhookPayload({
      statuses: [{ id: simulatedWaId, status: 'read', recipient_id: phone }],
    });
    const readResponse = await postWebhook(readPayload);
    assert.equal(readResponse.status, 200);
    const updatedRead = await query('SELECT status FROM messages WHERE id = ?', [outbound[0].id]);
    assert.equal(updatedRead[0].status, 'read');
  });

  test('admin dapat membalas manual lewat percakapan (tersimpan sebagai pesan admin)', async () => {
    const response = await auth(request(app).post(`/api/conversations/${conversationId}/messages`)).send({
      content: 'Terima kasih Bu, tim kami akan segera menghubungi.',
    });

    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.message.sender_type, 'admin');
    assert.equal(response.body.data.message.direction, 'outbound');
  });

  test('simulator: validasi input dan pemrosesan pesan sapaan', async () => {
    const invalid = await auth(request(app).post('/api/simulator/whatsapp')).send({ phone: '', message: '' });
    assert.equal(invalid.status, 400);

    const simPhone = uniqueDigits('62894', 8);
    const response = await auth(request(app).post('/api/simulator/whatsapp')).send({
      phone: simPhone,
      name: 'Kak Rina',
      message: 'Halo',
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    tracker.trackClient(response.body.data.client.id);
    assert.equal(response.body.data.request, null, 'Sapaan tidak boleh otomatis membuat permintaan proyek');
    assert.equal(response.body.data.mode, 'local');
    assert.equal(response.body.data.delivery.dryRun, true);
    assert.ok(response.body.data.reply.length > 5);
  });
});
