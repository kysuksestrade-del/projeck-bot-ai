process.env.NODE_ENV = 'test';
// Paksa mode lokal, tanpa kredensial eksternal, dan bot QR nonaktif agar test deterministik.
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';
process.env.AUTO_BUILD_FROM_CHAT = 'false';

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createCleanupTracker, pollUntil, uniqueDigits, uniqueSuffix } from './support/helpers.js';

let app;
let closeDatabase;
let query;
let config;
let tracker;
let auth;
let handleIncomingWebEvent;

const phone = uniqueDigits('62895', 8);
const waMessageId = `wamid.web.${uniqueSuffix()}`;
let clientId;
let conversationId;

function parseMetadata(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value;
}

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase, query } = await import('../src/config/database.js'));
  ({ default: config } = await import('../src/config/env.js'));
  ({ handleIncomingWebEvent } = await import('../src/services/whatsappService.js'));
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

describe('Bot WhatsApp via WhatsApp Web (QR/Baileys)', () => {
  test('status WhatsApp memuat transport & status bot QR', async () => {
    const response = await auth(request(app).get('/api/whatsapp/status'));
    assert.equal(response.status, 200);
    const data = response.body.data;
    assert.equal(data.transport, 'dry_run');
    assert.equal(data.dry_run, true);
    assert.equal(data.cloud_api_configured, false);
    assert.equal(data.whatsapp_web.enabled, false);
    assert.equal(data.whatsapp_web.connected, false);
    assert.equal(data.whatsapp_web.qr_data_url, null);
  });

  test('POST /api/whatsapp/web/start ditolak 400 saat bot QR dinonaktifkan', async () => {
    const response = await auth(request(app).post('/api/whatsapp/web/start'));
    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
  });

  test('event pesan Bot QR diproses: tersimpan, dibalas dry-run, request tercatat, duplikat diabaikan', async () => {
    const event = {
      waMessageId,
      from: phone,
      profileName: 'Bu Bot QR',
      messageType: 'text',
      rawType: 'text',
      content: 'Halo, saya ingin membuat website company profile untuk toko kopi saya.',
      timestamp: '1700000100',
      source: 'whatsapp_web',
    };

    const result = await handleIncomingWebEvent(event);
    assert.equal(result.handled, true);
    clientId = result.clientId;
    conversationId = result.conversationId;
    tracker.trackClient(clientId);

    // Event yang sama (ID pesan WhatsApp sama) tidak boleh diproses dua kali.
    const duplicate = await handleIncomingWebEvent(event);
    assert.equal(duplicate.handled, false);
    assert.equal(duplicate.duplicate, true);

    const conversation = await pollUntil(async () => {
      const res = await auth(request(app).get(`/api/conversations/${conversationId}`));
      if (res.status !== 200) return null;
      const messages = res.body.data.messages || [];
      return messages.some((message) => message.direction === 'outbound') ? res.body.data : null;
    }, { label: 'balasan agen untuk pesan Bot QR' });

    const outbound = conversation.messages.find((message) => message.direction === 'outbound');
    assert.equal(outbound.sender_type, 'ai');
    assert.equal(outbound.status, 'queued', 'Tanpa transport aktif, balasan disimpan sebagai dry-run (queued).');
    assert.ok(outbound.content.length > 10);
    const outboundMeta = parseMetadata(outbound.metadata);
    assert.equal(outboundMeta.dry_run, true);
    assert.equal(outboundMeta.transport, 'dry_run');

    const rows = await query('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC', [conversationId]);
    assert.equal(rows.length, 2);
    const inbound = rows.find((row) => row.direction === 'inbound');
    assert.equal(inbound.wa_message_id, waMessageId);
    assert.equal(inbound.content, event.content);
    const inboundMeta = parseMetadata(inbound.metadata);
    assert.equal(inboundMeta.source, 'whatsapp_web');
    assert.equal(inboundMeta.profile_name, 'Bu Bot QR');

    const duplicateCount = await query('SELECT COUNT(*) AS total FROM messages WHERE wa_message_id = ?', [waMessageId]);
    assert.equal(Number(duplicateCount[0].total), 1);

    const activities = await query(
      "SELECT * FROM ai_activity_logs WHERE conversation_id = ? AND action = 'inbound_message'",
      [conversationId],
    );
    assert.equal(activities.length, 1);
    assert.match(activities[0].summary, /bot QR/i);

    const requests = await pollUntil(async () => {
      const found = await query('SELECT * FROM project_requests WHERE client_id = ?', [clientId]);
      return found.length ? found : null;
    }, { label: 'request proyek dari pesan Bot QR' });
    assert.equal(requests[0].source, 'whatsapp');
    assert.equal(requests[0].category, 'new_project');
    assert.ok(requests[0].request_text.includes('website company profile'));
  });
});
