process.env.NODE_ENV = 'test';
// Paksa mode lokal & tanpa kredensial eksternal agar hasil test deterministik.
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';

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
let project;
let executor;
let tools;

const projectRoot = () => path.join(config.projectsDir, project.slug);

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase, query } = await import('../src/config/database.js'));
  ({ default: config } = await import('../src/config/env.js'));
  tools = await import('../src/tools/projectTools.js');
  tracker = createCleanupTracker();
  auth = (req) => req.set('x-admin-key', config.adminApiKey);

  const clientRes = await auth(request(app).post('/api/clients')).send({
    wa_phone: uniqueDigits('0891'),
    name: 'Client Uji Tools',
    business_name: 'Toko Uji Tools',
  });
  assert.equal(clientRes.status, 201, JSON.stringify(clientRes.body));
  tracker.trackClient(clientRes.body.data.id);

  const projectRes = await auth(request(app).post('/api/projects')).send({
    client_id: clientRes.body.data.id,
    name: 'Proyek Uji Tools Sandbox',
    description: 'Proyek untuk menguji tool file dan test runner.',
    auto_build: false,
  });
  assert.equal(projectRes.status, 201, JSON.stringify(projectRes.body));
  tracker.trackProject(projectRes.body.data.id);

  const rows = await query('SELECT * FROM projects WHERE id = ?', [projectRes.body.data.id]);
  project = rows[0];
  executor = tools.createProjectToolExecutor({ project, agent: 'developer_agent' });
});

after(async () => {
  try {
    if (tracker) await tracker.cleanup({ query, projectsDir: config.projectsDir });
  } finally {
    await closeDatabase();
  }
});

describe('Tool proyek: tulis, baca, edit file', () => {
  test('write_project_file membuat file di folder proyek dan mencatat project_files', async () => {
    const result = await executor('write_project_file', {
      file_path: 'public/hello.txt',
      content: 'Halo dari sandbox\n',
      description: 'File uji',
    });

    assert.equal(result.ok, true);
    assert.equal(result.file_path, 'public/hello.txt');
    assert.equal(result.action, 'created');

    const onDisk = await fs.readFile(path.join(projectRoot(), 'public', 'hello.txt'), 'utf8');
    assert.equal(onDisk, 'Halo dari sandbox\n');

    const rows = await query('SELECT * FROM project_files WHERE project_id = ? AND file_path = ?', [project.id, 'public/hello.txt']);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].last_action, 'created');
    assert.equal(rows[0].file_type, 'file');
    assert.equal(rows[0].language, 'text');
  });

  test('write_project_file kedua kali memperbarui file (action updated)', async () => {
    const result = await executor('write_project_file', {
      file_path: 'public/hello.txt',
      content: 'Halo lagi\n',
    });
    assert.equal(result.action, 'updated');
    const rows = await query('SELECT last_action FROM project_files WHERE project_id = ? AND file_path = ?', [project.id, 'public/hello.txt']);
    assert.equal(rows[0].last_action, 'updated');
  });

  test('read_project_file mengembalikan isi dan jumlah baris', async () => {
    const result = await executor('read_project_file', { file_path: 'public/hello.txt' });
    assert.equal(result.file_path, 'public/hello.txt');
    assert.equal(result.content, 'Halo lagi\n');
    assert.equal(result.lines, 2);
  });

  test('edit_project_file mengganti teks yang ditemukan', async () => {
    const result = await executor('edit_project_file', {
      file_path: 'public/hello.txt',
      old_text: 'lagi',
      new_text: 'dunia',
    });
    assert.equal(result.ok, true);
    assert.equal(result.replaced_occurrences, 1);
    const content = await fs.readFile(path.join(projectRoot(), 'public', 'hello.txt'), 'utf8');
    assert.equal(content, 'Halo dunia\n');
  });

  test('edit_project_file menolak teks yang tidak ditemukan', async () => {
    const result = await executor('edit_project_file', {
      file_path: 'public/hello.txt',
      old_text: 'teks-yang-tidak-ada',
      new_text: 'apa saja',
    });
    assert.match(result.error, /tidak ditemukan/);
  });

  test('list_project_files memuat file yang dibuat', async () => {
    const result = await executor('list_project_files', {});
    assert.equal(result.project, project.slug);
    assert.ok(result.files.includes('public/hello.txt'));
  });

  test('tool tidak dikenal mengembalikan error dan tercatat', async () => {
    const result = await executor('tool_tidak_ada', {});
    assert.match(result.error, /tidak dikenal/);
    const rows = await query("SELECT status FROM ai_activity_logs WHERE project_id = ? AND tool_name = 'tool_tidak_ada'", [project.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'failed');
  });

  test('setiap pemanggilan tool tercatat di ai_activity_logs', async () => {
    const rows = await query("SELECT COUNT(*) AS total FROM ai_activity_logs WHERE project_id = ? AND action = 'tool_call'", [project.id]);
    assert.ok(Number(rows[0].total) >= 7);
  });
});

describe('Tool proyek: keamanan path (sandbox)', () => {
  const escapeAttempts = [
    '../../.env',
    'src/../../.env',
    '..\\..\\.env',
    '/etc/passwd',
    'C:\\Windows\\win.ini',
    '.git/config',
    'node_modules/express/package.json',
  ];

  test('read_project_file menolak path di luar proyek / folder terlarang', async () => {
    for (const attempt of escapeAttempts) {
      const result = await executor('read_project_file', { file_path: attempt });
      assert.ok(result.error, `path "${attempt}" seharusnya ditolak`);
      assert.equal(result.content, undefined);
    }
  });

  test('write_project_file menolak path keluar proyek dan tidak membuat file', async () => {
    const evilPath = path.join(config.projectsDir, 'evil-sandbox-escape.txt');
    const result = await executor('write_project_file', {
      file_path: '../evil-sandbox-escape.txt',
      content: 'tidak boleh',
    });
    assert.match(result.error, /tidak boleh keluar dari folder proyek/);
    await assert.rejects(fs.access(evilPath));

    const absolute = await executor('write_project_file', {
      file_path: evilPath,
      content: 'tidak boleh',
    });
    assert.match(absolute.error, /path relatif/);
  });

  test('projectTools.writeProjectFile langsung juga memvalidasi path', async () => {
    await assert.rejects(
      tools.writeProjectFile(project, '../../evil.txt', 'x'),
      /tidak boleh keluar dari folder proyek/,
    );
  });

  test('file yang tidak ada mengembalikan error yang jelas', async () => {
    const result = await executor('read_project_file', { file_path: 'tidak-ada.txt' });
    assert.ok(result.error);
  });
});

describe('Tool proyek: test runner sandbox', () => {
  test('tanpa file test, run_project_tests melaporkan gagal dengan jelas', async () => {
    const result = await executor('run_project_tests', {});
    assert.equal(result.passed, false);
    assert.equal(result.tests, 0);
    assert.match(result.stderr, /Belum ada file pengujian/);
  });

  test('test lulus dijalankan di sandbox tanpa membocorkan environment', async () => {
    process.env.AIWD_TEST_SECRET = 'jangan-bocor';
    try {
      await executor('write_project_file', {
        file_path: 'tests/sandbox.test.js',
        content: [
          "import test from 'node:test';",
          "import assert from 'node:assert/strict';",
          "import fs from 'node:fs';",
          '',
          "test('file proyek terlihat dari cwd proyek', () => {",
          "  assert.equal(fs.existsSync('public/hello.txt'), true);",
          '});',
          '',
          "test('variabel environment rahasia tidak diteruskan ke sandbox', () => {",
          '  assert.equal(process.env.AIWD_TEST_SECRET, undefined);',
          '  assert.equal(process.env.OPENAI_API_KEY, undefined);',
          '  assert.equal(process.env.ADMIN_API_KEY, undefined);',
          "  assert.equal(process.env.NODE_ENV, 'test');",
          '});',
          '',
        ].join('\n'),
      });

      const result = await executor('run_project_tests', {});
      assert.equal(result.passed, true, `${result.stdout}\n${result.stderr}`);
      assert.equal(result.exitCode, 0);
      assert.equal(result.tests, 2);
      assert.equal(result.passedCount, 2);
      assert.equal(result.failedCount, 0);
      assert.deepEqual(result.testFiles, ['tests/sandbox.test.js']);
      assert.ok(result.durationMs >= 0);
    } finally {
      delete process.env.AIWD_TEST_SECRET;
    }
  });

  test('test gagal membuat passed=false dan failedCount akurat', async () => {
    await executor('write_project_file', {
      file_path: 'tests/gagal.test.js',
      content: [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        '',
        "test('sengaja gagal', () => {",
        '  assert.equal(1, 2);',
        '});',
        '',
      ].join('\n'),
    });

    const result = await executor('run_project_tests', {});
    assert.equal(result.passed, false);
    assert.notEqual(result.exitCode, 0);
    assert.ok(result.failedCount >= 1);
    assert.ok(result.tests >= 3);
    assert.ok(result.testFiles.includes('tests/gagal.test.js'));

    const runs = executor.getTestRuns();
    assert.ok(runs.length >= 3);
    assert.equal(executor.getLastTestRun().passed, false);
  });
});
