process.env.NODE_ENV = 'test';
process.env.WHATSAPP_WEB_ENABLED = 'false';

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

let app;
let closeDatabase;
let config;

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase } = await import('../src/config/database.js'));
  ({ default: config } = await import('../src/config/env.js'));
});

after(async () => {
  await closeDatabase();
});

describe('Autentikasi admin & dashboard statis', () => {
  test('endpoint admin tanpa kunci mengembalikan 401', async () => {
    const response = await request(app).get('/api/clients');

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 401);
    assert.match(response.body.error.message, /Akses admin diperlukan/);
  });

  test('kunci admin yang salah ditolak 401', async () => {
    const response = await request(app).get('/api/dashboard/overview').set('x-admin-key', 'kunci-palsu-123456');

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
  });

  test('Authorization Bearer dengan kunci benar diterima', async () => {
    const response = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${config.adminApiKey}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(typeof response.body.data.stats.total_clients, 'number');
    assert.equal(typeof response.body.data.system.ai_mode, 'string');
  });

  test('x-admin-key dengan kunci benar diterima untuk daftar client', async () => {
    const response = await request(app).get('/api/clients').set('x-admin-key', config.adminApiKey);

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.ok(Array.isArray(response.body.data));
    assert.ok(response.body.meta);
  });

  test('path admin tidak dikenal mengembalikan 404 setelah lolos autentikasi', async () => {
    const response = await request(app)
      .get('/api/clients/1/endpoint-tidak-ada')
      .set('x-admin-key', config.adminApiKey);

    assert.equal(response.status, 404);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 404);
  });

  test('semua prefix admin dilindungi (projects, maintenance, reports, ai-activities)', async () => {
    for (const path of [
      '/api/projects',
      '/api/project-requests',
      '/api/conversations',
      '/api/maintenance/tasks',
      '/api/reports',
      '/api/ai-activities',
      '/api/project-files',
      '/api/messages',
    ]) {
      const response = await request(app).get(path);
      assert.equal(response.status, 401, `${path} seharusnya 401 tanpa kunci admin`);
    }
  });

  test('simulator WhatsApp dan status WhatsApp wajib kunci admin', async () => {
    const simulate = await request(app).post('/api/simulator/whatsapp').send({ phone: '08123456789', message: 'Halo' });
    assert.equal(simulate.status, 401);

    const status = await request(app).get('/api/whatsapp/status');
    assert.equal(status.status, 401);

    const statusAuthed = await request(app).get('/api/whatsapp/status').set('x-admin-key', config.adminApiKey);
    assert.equal(statusAuthed.status, 200);
    assert.equal(statusAuthed.body.data.webhook_path, '/api/webhooks/whatsapp');
    assert.equal(typeof statusAuthed.body.data.dry_run, 'boolean');
  });

  test('dashboard statis tersedia di /admin/ beserta asetnya', async () => {
    const page = await request(app).get('/admin/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.text, /id="login-view"/);
    assert.match(page.text, /id="content"/);
    assert.match(page.text, /assets\/app\.js/);

    const script = await request(app).get('/admin/assets/app.js');
    assert.equal(script.status, 200);
    assert.match(script.headers['content-type'], /javascript/);

    const css = await request(app).get('/admin/assets/styles.css');
    assert.equal(css.status, 200);
    assert.match(css.headers['content-type'], /text\/css/);
  });

  test('preview dengan slug tidak valid ditolak', async () => {
    const traversal = await request(app).get('/preview/..%2F..%2Fsrc/');
    assert.notEqual(traversal.status, 200);

    const unknown = await request(app).post('/api/preview/slug-tidak-ada-xyz/contact').send({
      name: 'Tamu',
      email: 'tamu@example.com',
      message: 'Pesan uji yang cukup panjang.',
    });
    assert.equal(unknown.status, 404);
  });
});
