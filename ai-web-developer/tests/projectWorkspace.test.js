process.env.NODE_ENV = 'test';
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';
process.env.AUTO_BUILD_FROM_CHAT = 'false';

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createCleanupTracker, uniqueDigits } from './support/helpers.js';

let app;
let closeDatabase;
let query;
let config;
let tracker;
let auth;
let clientId;
let project;

const projectDir = () => path.join(config.projectsDir, project.slug);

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

describe('Workspace proyek: file otomatis + editor admin', () => {
  test('1. Proyek baru otomatis dibuatkan folder & file awal di folder proyek', async () => {
    const clientRes = await auth(request(app).post('/api/clients')).send({
      wa_phone: uniqueDigits('0892'),
      name: 'Client Uji Workspace',
      business_name: 'Toko Uji Workspace',
    });
    assert.equal(clientRes.status, 201, JSON.stringify(clientRes.body));
    clientId = clientRes.body.data.id;
    tracker.trackClient(clientId);

    const res = await auth(request(app).post('/api/projects')).send({
      client_id: clientId,
      name: 'Website Uji Editor Admin',
      description: 'Proyek untuk menguji pembuatan file otomatis dan editor admin.',
      auto_build: false,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    project = res.body.data;
    tracker.trackProject(project.id);
    assert.equal(project.status, 'planning');

    const dir = projectDir();
    for (const filePath of ['README.md', 'public/index.html', 'public/styles.css', 'public/app.js']) {
      await fs.access(path.join(dir, ...filePath.split('/')));
    }

    const indexContent = await fs.readFile(path.join(dir, 'public', 'index.html'), 'utf8');
    assert.match(indexContent, /Website Uji Editor Admin/);

    const detail = await auth(request(app).get(`/api/projects/${project.id}`));
    assert.equal(detail.status, 200);
    assert.equal(path.resolve(detail.body.data.project_dir), path.resolve(dir));
    const recorded = detail.body.data.files.map((file) => file.file_path);
    for (const filePath of ['README.md', 'public/index.html', 'public/styles.css', 'public/app.js']) {
      assert.ok(recorded.includes(filePath), `File ${filePath} harus tercatat di project_files`);
    }

    const list = await auth(request(app).get(`/api/projects/${project.id}/files`));
    assert.equal(list.status, 200);
    assert.equal(path.resolve(list.body.data.directory), path.resolve(dir));
    const diskFiles = list.body.data.files.map((file) => file.file_path);
    assert.ok(diskFiles.includes('public/index.html'));
    assert.ok(diskFiles.includes('README.md'));

    // Pratinjau sudah bisa dibuka walau build belum dijalankan.
    const preview = await request(app).get(`/preview/${project.slug}/`);
    assert.equal(preview.status, 200);
    assert.match(preview.text, /Website Uji Editor Admin/);
  });

  test('2. Admin dapat membaca dan mengubah file proyek (tersimpan di disk & tercatat)', async () => {
    const read = await auth(request(app).get(`/api/projects/${project.id}/files/content`)).query({ path: 'public/index.html' });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.match(read.body.data.content, /Website Uji Editor Admin/);
    assert.equal(read.body.data.language, 'html');

    const newContent = '<!DOCTYPE html>\n<html lang="id"><body><h1>Diubah Admin</h1></body></html>\n';
    const save = await auth(request(app).put(`/api/projects/${project.id}/files`)).send({
      file_path: 'public/index.html',
      content: newContent,
    });
    assert.equal(save.status, 200, JSON.stringify(save.body));
    assert.equal(save.body.data.action, 'updated');
    assert.equal(save.body.data.file_path, 'public/index.html');
    assert.equal(await fs.readFile(path.join(projectDir(), 'public', 'index.html'), 'utf8'), newContent);

    const reread = await auth(request(app).get(`/api/projects/${project.id}/files/content`)).query({ path: 'public/index.html' });
    assert.equal(reread.status, 200);
    assert.equal(reread.body.data.content, newContent);

    const preview = await request(app).get(`/preview/${project.slug}/`);
    assert.equal(preview.status, 200);
    assert.match(preview.text, /Diubah Admin/);

    // Admin juga dapat membuat file baru (termasuk di subfolder baru).
    const create = await auth(request(app).put(`/api/projects/${project.id}/files`)).send({
      file_path: 'public/catatan-admin.txt',
      content: 'Catatan dari admin.\n',
    });
    assert.equal(create.status, 200, JSON.stringify(create.body));
    assert.equal(create.body.data.action, 'created');
    assert.equal(await fs.readFile(path.join(projectDir(), 'public', 'catatan-admin.txt'), 'utf8'), 'Catatan dari admin.\n');

    const rows = await query("SELECT last_action FROM project_files WHERE project_id = ? AND file_path = 'public/index.html'", [project.id]);
    assert.equal(rows[0].last_action, 'updated');
    const logs = await query(
      "SELECT status FROM ai_activity_logs WHERE project_id = ? AND agent = 'admin' AND action = 'file_edit' ORDER BY id DESC",
      [project.id],
    );
    assert.ok(logs.length >= 2, 'Setiap penyimpanan file oleh admin harus tercatat di ai_activity_logs');
    assert.ok(logs.every((log) => log.status === 'success'));
  });

  test('3. Validasi path & file: keluar folder proyek ditolak, file tak ada 404', async () => {
    const escape = await auth(request(app).put(`/api/projects/${project.id}/files`)).send({
      file_path: '../keluar-proyek.txt',
      content: 'tidak boleh',
    });
    assert.equal(escape.status, 400);
    await assert.rejects(fs.access(path.join(config.projectsDir, 'keluar-proyek.txt')));

    const noPath = await auth(request(app).put(`/api/projects/${project.id}/files`)).send({ content: 'isi' });
    assert.equal(noPath.status, 400);

    const missing = await auth(request(app).get(`/api/projects/${project.id}/files/content`)).query({ path: 'public/tidak-ada.txt' });
    assert.equal(missing.status, 404);

    const noQuery = await auth(request(app).get(`/api/projects/${project.id}/files/content`));
    assert.equal(noQuery.status, 400);
  });

  test('4. "Pastikan File" membuat ulang file awal yang hilang tanpa menimpa perubahan admin', async () => {
    await fs.rm(path.join(projectDir(), 'public', 'app.js'));
    const ensure = await auth(request(app).post(`/api/projects/${project.id}/files/ensure`)).send({});
    assert.equal(ensure.status, 200, JSON.stringify(ensure.body));
    assert.deepEqual(ensure.body.data.created, ['public/app.js']);
    assert.ok(ensure.body.data.existing.includes('README.md'));
    assert.ok(ensure.body.data.existing.includes('public/index.html'));
    assert.ok(ensure.body.data.existing.includes('public/styles.css'));

    const recreated = await fs.readFile(path.join(projectDir(), 'public', 'app.js'), 'utf8');
    assert.match(recreated, /projectReady/);
    const adminIndex = await fs.readFile(path.join(projectDir(), 'public', 'index.html'), 'utf8');
    assert.match(adminIndex, /Diubah Admin/, 'Perubahan admin tidak boleh ditimpa');

    const again = await auth(request(app).post(`/api/projects/${project.id}/files/ensure`)).send({});
    assert.equal(again.status, 200);
    assert.deepEqual(again.body.data.created, []);

    const detail = await auth(request(app).get(`/api/projects/${project.id}`));
    const recorded = detail.body.data.files.map((file) => file.file_path);
    assert.ok(recorded.includes('public/app.js'));
    assert.ok(recorded.includes('public/catatan-admin.txt'));
  });
});
