process.env.NODE_ENV = 'test';
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';
process.env.AUTO_BUILD_FROM_CHAT = 'true';

// Aktifkan gate jam operasional khusus untuk berkas uji ini, lalu pilih jendela
// operasional yang dijamin sedang TUTUP saat test berjalan (mulai 1 jam dari sekarang).
process.env.TEST_BOT_OPERATING_HOURS = '1';
process.env.BOT_OPERATING_HOURS_ENABLED = 'true';
process.env.BOT_TIMEZONE = 'Asia/Jakarta';

function zonedNowMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return (hour * 60 + minute) % 1440;
}

function formatClock(minutes) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

const currentMinutes = zonedNowMinutes();
process.env.BOT_ACTIVE_START = formatClock(currentMinutes + 60);
process.env.BOT_ACTIVE_END = formatClock(currentMinutes + 120);

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createCleanupTracker, uniqueDigits } from './support/helpers.js';

let app;
let config;
let closeDatabase;
let query;
let tracker;
let auth;
let clientId;

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ default: config } = await import('../src/config/env.js'));
  ({ closeDatabase, query } = await import('../src/config/database.js'));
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

describe('Gate jam operasional bot', () => {
  test('status WhatsApp melaporkan jadwal & sedang di luar jam operasional', async () => {
    const response = await request(app).get('/api/whatsapp/status').set('x-admin-key', config.adminApiKey);
    assert.equal(response.status, 200);
    const hours = response.body.data.operating_hours;
    assert.ok(hours, 'operating_hours harus ada di status');
    assert.equal(hours.enabled, true);
    assert.equal(hours.is_open, false);
    assert.equal(hours.timezone, 'Asia/Jakarta');
    assert.equal(hours.timezone_label, 'WIB');
    assert.equal(hours.status_text, 'Di luar jam operasional');
    assert.match(hours.label, /^\d{2}\.\d{2}–\d{2}\.\d{2} WIB$/);
  });

  test('simulator di luar jam operasional: pesan tersimpan, tanpa balasan, request, atau auto-build', async () => {
    const phone = uniqueDigits('62896', 8);
    const message = 'Halo, saya ingin membuat website company profile untuk toko roti saya.';

    const response = await request(app)
      .post('/api/simulator/whatsapp')
      .set('x-admin-key', config.adminApiKey)
      .send({ phone, name: 'Di Luar Jam', message });

    assert.equal(response.status, 201);
    const data = response.body.data;
    clientId = data.client.id;
    tracker.trackClient(clientId);
    assert.equal(data.skipped, true);
    assert.equal(data.skip_reason, 'outside_operating_hours');
    assert.equal(data.reply, null);
    assert.equal(data.outboundMessage, null);
    assert.equal(data.request, null);
    assert.equal(data.auto_project, null);
    assert.equal(data.operating_hours.is_open, false);
    assert.equal(data.delivery.skipped, true);
    assert.equal(data.delivery.sent, false);

    const conversationId = data.conversation_id;
    const messages = await query('SELECT direction, content FROM messages WHERE conversation_id = ? ORDER BY id', [conversationId]);
    assert.equal(messages.length, 1, 'hanya pesan masuk yang tersimpan');
    assert.equal(messages[0].direction, 'inbound');
    assert.equal(messages[0].content, message);

    const requests = await query('SELECT id FROM project_requests WHERE client_id = ?', [clientId]);
    assert.equal(requests.length, 0, 'tidak membuat permintaan di luar jam operasional');
    const projects = await query('SELECT id FROM projects WHERE client_id = ?', [clientId]);
    assert.equal(projects.length, 0, 'tidak memicu auto-build di luar jam operasional');

    const logs = await query(
      `SELECT action, status, summary FROM ai_activity_logs
       WHERE client_id = ? AND action = 'process_message' AND status = 'info'`,
      [clientId],
    );
    assert.equal(logs.length, 1, 'aktivitas skip tercatat di ai_activity_logs');
    assert.match(logs[0].summary, /di luar jam operasional/i);
    assert.match(logs[0].summary, /tanpa dibalas/i);

    // Pesan masuk tetap terlihat lewat API percakapan admin.
    const detail = await request(app).get(`/api/conversations/${conversationId}`).set('x-admin-key', config.adminApiKey);
    assert.equal(detail.status, 200);
    const detailMessages = detail.body.data.messages || detail.body.data.conversation?.messages || [];
    assert.equal(detailMessages.length, 1);
  });
});
