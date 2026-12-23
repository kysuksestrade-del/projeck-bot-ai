process.env.NODE_ENV = 'test';
// Mode lokal (tanpa OpenAI), WhatsApp dry-run, GitHub nonaktif, dan auto-build dari chat AKTIF.
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';
process.env.AUTO_BUILD_FROM_CHAT = 'true';

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createCleanupTracker, pollUntil, uniqueDigits } from './support/helpers.js';

let app;
let closeDatabase;
let query;
let config;
let tracker;
let auth;

const phone = uniqueDigits('0897', 8);
let clientId;
let conversationId;
let projectId;
let activeProjectId;
let slug;
let requestId;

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

describe('Auto-build proyek dari chat WhatsApp (mode lokal)', () => {
  test('1. Pesan permintaan baru dari simulator dibalas dan otomatis membuat + membangun proyek', async () => {
    assert.equal(config.chat.autoBuildFromChat, true, 'AUTO_BUILD_FROM_CHAT harus terbaca aktif');

    const res = await auth(request(app).post('/api/simulator/whatsapp')).send({
      phone,
      name: 'Pak Otomatis',
      message: 'Halo, saya ingin membuat website company profile untuk toko roti saya.',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const data = res.body.data;

    clientId = data.client.id;
    conversationId = data.conversation_id;
    tracker.trackClient(clientId);

    assert.equal(data.mode, 'local');
    assert.equal(data.delivery.dryRun, true);
    assert.ok(data.request, 'Permintaan harus tercatat');
    requestId = data.request.id;
    const auto = data.auto_project;
    assert.ok(auto, 'Respons simulator harus memuat auto_project');
    assert.equal(auto.created, true);
    assert.equal(auto.build_started, true);
    assert.ok(auto.project?.id, 'Proyek otomatis harus punya ID');
    projectId = auto.project.id;
    slug = auto.project.slug;
    tracker.trackProject(projectId);

    assert.equal(data.request.category, 'new_project');
    assert.equal(data.request.title, 'Website company profile untuk toko roti', 'Judul request dibersihkan dari sapaan');
    assert.ok(slug.length <= 40, `Slug folder proyek harus ringkas (<= 40 karakter), didapat "${slug}"`);
    assert.equal(slug, 'web-company-profile-toko-roti', 'Slug folder proyek diambil dari kata kunci penting, bukan kalimat client mentah');

    // Proyek otomatis langsung dibuatkan folder + file awal di disk (walau build masih berjalan).
    const autoDir = path.join(config.projectsDir, slug);
    for (const starter of ['README.md', 'public/index.html', 'public/styles.css', 'public/app.js']) {
      await fs.access(path.join(autoDir, ...starter.split('/')));
    }
    assert.ok(['approved', 'in_progress', 'completed'].includes(data.request.status), `Status request tak terduga: ${data.request.status}`);
    assert.equal(Number(data.request.project_id), Number(projectId));
    assert.match(data.reply, /otomatis/i);
    assert.ok(data.reply.includes(auto.project.name), 'Balasan menyebut nama proyek');
    assert.ok(data.reply.includes(`#${requestId}`), 'Balasan menyebut nomor request');
    assert.match(data.reply, /lulus pengujian/i);

    // Tunggu build background selesai.
    const project = await pollUntil(async () => {
      const res2 = await auth(request(app).get(`/api/projects/${projectId}`));
      if (res2.status !== 200) return null;
      const detail = res2.body.data;
      if (detail.is_busy) return null;
      return ['completed', 'on_hold', 'cancelled'].includes(detail.status) ? detail : null;
    }, { timeoutMs: 60000, intervalMs: 350, label: 'auto-build proyek selesai' });

    assert.equal(project.status, 'completed', JSON.stringify(project.reports?.map((report) => report.summary)));
    assert.equal(project.deployment_status, 'ready');
    assert.ok(project.files.some((file) => file.file_path === 'public/index.html'));
    assert.ok(project.files.some((file) => file.file_path === 'tests/project.test.js'));

    const report = project.reports.find((item) => item.report_type === 'project');
    assert.ok(report, 'Laporan proyek harus dibuat');
    assert.equal(report.status, 'final');
    assert.match(report.content, /Status: LULUS/);
    assert.equal(report.metadata?.trigger, 'auto_chat:whatsapp_local');
    assert.equal(report.metadata?.tests?.passed, true);

    const toolActivities = project.recent_activities.filter((activity) => activity.action === 'tool_call');
    assert.ok(toolActivities.length >= 8, `Tool call harus tercatat, ditemukan ${toolActivities.length}`);

    // Request terkait ditandai selesai setelah build sukses.
    const reqRes = await auth(request(app).get(`/api/project-requests/${requestId}`));
    assert.equal(reqRes.status, 200);
    assert.equal(reqRes.body.data.status, 'completed');
    assert.equal(Number(reqRes.body.data.project_id), Number(projectId));

    // Pratinjau website dapat diakses publik.
    const preview = await request(app).get(`/preview/${slug}/`);
    assert.equal(preview.status, 200);
    assert.match(preview.text, /id="contact-form"/);

    // Notifikasi otomatis terkirim ke percakapan yang sama (dry-run).
    const conversation = await auth(request(app).get(`/api/conversations/${conversationId}`));
    assert.equal(conversation.status, 200);
    const outbound = conversation.body.data.messages.filter((message) => message.direction === 'outbound');
    assert.ok(outbound.length >= 2, 'Harus ada balasan agen + notifikasi build selesai');
    assert.ok(outbound.some((message) => message.content.includes('selesai dibangun')), 'Notifikasi build selesai terkirim');
    assert.ok(outbound.some((message) => message.content.includes(`/preview/${slug}/`)), 'Notifikasi menyertakan URL pratinjau');
  });

  test('2. Permintaan baru saat proyek lain masih aktif ditautkan ke proyek aktif (tidak membuat proyek ganda)', async () => {
    const active = await auth(request(app).post('/api/projects')).send({
      client_id: clientId,
      name: 'Proyek Aktif Uji',
      description: 'Proyek yang masih direncanakan.',
      auto_build: false,
    });
    assert.equal(active.status, 201, JSON.stringify(active.body));
    activeProjectId = active.body.data.id;
    tracker.trackProject(activeProjectId);
    assert.equal(active.body.data.status, 'planning');
    assert.equal(Number(active.body.data.client_id), Number(clientId));

    const beforeCount = await query('SELECT COUNT(*) AS total FROM projects WHERE client_id = ?', [clientId]);

    const res = await auth(request(app).post('/api/simulator/whatsapp')).send({
      phone,
      message: 'Halo kak, saya mau buat website katalog produk juga.',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const data = res.body.data;

    assert.ok(data.request, 'Permintaan tetap tercatat');
    assert.equal(data.request.category, 'new_project');
    assert.equal(Number(data.request.project_id), Number(activeProjectId), 'Request ditautkan ke proyek aktif');

    assert.equal(data.auto_project.created, false);
    assert.equal(data.auto_project.linked_existing, true);
    assert.equal(data.auto_project.build_started, false);
    assert.equal(Number(data.auto_project.project.id), Number(activeProjectId));
    assert.match(data.reply, /tautkan/i);
    assert.ok(data.reply.includes('Proyek Aktif Uji'));

    const afterCount = await query('SELECT COUNT(*) AS total FROM projects WHERE client_id = ?', [clientId]);
    assert.equal(Number(afterCount[0].total), Number(beforeCount[0].total), 'Tidak boleh ada proyek baru');
  });

  test('3. Pesan lanjutan (bug, terima kasih) tetap dibalas; hanya new_project yang memicu proyek', async () => {
    const beforeCount = await query('SELECT COUNT(*) AS total FROM projects WHERE client_id = ?', [clientId]);

    const bug = await auth(request(app).post('/api/simulator/whatsapp')).send({
      phone,
      message: 'Website saya error, halaman kontak tidak bisa dibuka.',
    });
    assert.equal(bug.status, 201, JSON.stringify(bug.body));
    assert.equal(bug.body.data.request.category, 'bug');
    assert.equal(Number(bug.body.data.request.project_id), Number(activeProjectId), 'Bug ditautkan ke proyek terbaru milik client');
    assert.equal(bug.body.data.auto_project, null);
    assert.ok(bug.body.data.reply.length > 20);

    const thanks = await auth(request(app).post('/api/simulator/whatsapp')).send({ phone, message: 'Terima kasih ya kak' });
    assert.equal(thanks.status, 201, JSON.stringify(thanks.body));
    assert.equal(thanks.body.data.request, null, 'Ucapan terima kasih tidak membuat request baru');
    assert.equal(thanks.body.data.auto_project, null);
    assert.match(thanks.body.data.reply, /Sama-sama/i);

    const afterCount = await query('SELECT COUNT(*) AS total FROM projects WHERE client_id = ?', [clientId]);
    assert.equal(Number(afterCount[0].total), Number(beforeCount[0].total), 'Tidak boleh ada proyek baru dari pesan non-proyek');
  });

  test('4. Daftar pesan masuk untuk dashboard memuat pesan terbaru beserta data client', async () => {
    const res = await auth(request(app).get('/api/messages?direction=inbound&limit=10'));
    assert.equal(res.status, 200);
    const items = res.body.data;
    assert.ok(items.length >= 3);
    assert.ok(items.every((item) => item.direction === 'inbound'));
    assert.ok(items.some((item) => Number(item.client_id) === Number(clientId) && item.content.includes('Terima kasih')));
    const mine = items.find((item) => Number(item.client_id) === Number(clientId));
    assert.ok(mine.client_name && mine.wa_phone, 'Data client ikut agar daftar pesan masuk dapat ditampilkan');
    assert.equal(mine.conversation_id, conversationId);
  });

  test('5. Status sistem melaporkan auto-build chat aktif', async () => {
    const overview = await auth(request(app).get('/api/dashboard/overview'));
    assert.equal(overview.status, 200);
    assert.equal(overview.body.data.system.auto_build_from_chat, true);

    const status = await auth(request(app).get('/api/whatsapp/status'));
    assert.equal(status.status, 200);
    assert.equal(status.body.data.auto_build_from_chat, true);
  });
});
