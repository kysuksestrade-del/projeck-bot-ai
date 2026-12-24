import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { buildTemplateFiles } from '../src/agents/localProjectBuilder.js';
import {
  analyzeLocalProject,
  detectLocalAppType,
  formatLocalPlanLines,
  LOCAL_APP_TYPES,
} from '../src/agents/localProjectPlanner.js';
import { formatQualityGateLines, runLocalQualityGate, summarizeQualityGate } from '../src/agents/localQualityGate.js';

const SAMPLES = [
  {
    appType: 'company_profile',
    text: 'Halo, saya ingin membuat website company profile untuk toko kue saya.',
    htmlMarker: 'id="contact-form"',
    planMarker: 'Halaman/bagian',
  },
  {
    appType: 'savings_tracker',
    text: 'Aplikasi tabungan harian untuk mencatat uang masuk dan pengeluaran dengan saldo otomatis.',
    htmlMarker: 'id="transaction-form"',
    planMarker: 'Saldo otomatis',
  },
  {
    appType: 'catalog_order',
    text: 'Toko online dengan katalog produk dan formulir pemesanan.',
    htmlMarker: 'id="order-form"',
    planMarker: 'Katalog produk',
  },
  {
    appType: 'booking',
    text: 'Website reservasi salon dengan booking jadwal dan jam layanan.',
    htmlMarker: 'id="booking-form"',
    planMarker: 'reservasi',
  },
  {
    appType: 'portfolio_blog',
    text: 'Website portofolio dan blog artikel yang bisa dikelola sendiri.',
    htmlMarker: 'id="article-form"',
    planMarker: 'portofolio',
  },
  {
    appType: 'dashboard_crud',
    text: 'Dashboard admin dengan CRUD data inventaris barang.',
    htmlMarker: 'id="crud-form"',
    planMarker: 'Dashboard',
  },
];

function sampleProject(sample, index = 0) {
  return {
    name: `Proyek Skill Lokal ${index + 1}`,
    slug: `proyek-skill-lokal-${sample.appType.replace(/_/g, '-')}-${index + 1}`,
    description: sample.text,
    requirements: sample.text,
  };
}

async function withTempProject(files, callback) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiwd-skill-'));
  try {
    for (const [filePath, content] of Object.entries(files)) {
      const target = path.join(dir, filePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content, 'utf8');
    }
    return await callback(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe('Skill lokal senior developer (tanpa OpenAI)', () => {
  test('1. Deteksi 6 jenis aplikasi dan rencana kerja sebelum build', () => {
    const detected = SAMPLES.map((sample, index) => detectLocalAppType(sampleProject(sample, index)));
    assert.deepEqual(detected, SAMPLES.map((sample) => sample.appType));

    for (const [index, sample] of SAMPLES.entries()) {
      const project = sampleProject(sample, index);
      const plan = analyzeLocalProject(project);
      assert.equal(plan.appType, sample.appType);
      assert.equal(plan.label, LOCAL_APP_TYPES[sample.appType].label);
      assert.ok(plan.pages.length >= 3, 'Rencana harus memuat halaman/bagian');
      assert.ok(plan.features.length >= 4, 'Rencana harus memuat fitur utama');
      assert.ok(plan.entities.length >= 1);
      assert.ok(plan.endpoints.includes('GET /api/health'));
      assert.ok(plan.endpoints.includes('POST /api/contact'));
      assert.ok(plan.acceptance.length >= 2);
      assert.ok(plan.securityChecklist.some((item) => /XSS/i.test(item)));

      const lines = formatLocalPlanLines(plan);
      assert.ok(lines.join('\n').toLowerCase().includes(sample.planMarker.toLowerCase()), lines.join('\n') + `\n(tidak memuat ${sample.planMarker})`);
      assert.ok(lines.some((line) => line.includes('Kriteria penerimaan')));
    }
  });

  test('2. Semua template lokal lengkap dan lulus quality gate', () => {
    for (const [index, sample] of SAMPLES.entries()) {
      const project = sampleProject(sample, index);
      const files = buildTemplateFiles({ project, client: { name: 'Klien Uji', business_name: 'Usaha Uji' } });
      for (const required of [
        'package.json',
        'README.md',
        'public/index.html',
        'public/styles.css',
        'public/app.js',
        'backend/server.js',
        'database/schema.sql',
        'tests/project.test.js',
      ]) {
        assert.ok(files[required], `${sample.appType}: ${required} harus ada`);
      }
      assert.ok(files['public/index.html'].includes(sample.htmlMarker), `${sample.appType}: penanda ${sample.htmlMarker}`);
      assert.doesNotMatch(files['public/app.js'], /\binnerHTML\b/, `${sample.appType}: app.js tanpa innerHTML`);

      const gate = runLocalQualityGate(files, { appType: sample.appType });
      const failed = gate.checks.filter((check) => check.status !== 'pass');
      assert.equal(gate.passed, true, `${sample.appType} gagal: ${failed.map((c) => `${c.id}: ${c.detail}`).join('; ')}`);
      assert.equal(gate.failedCount, 0);
      assert.ok(gate.total >= 11);
      assert.ok(formatQualityGateLines(gate)[0].includes('LULUS'));
      const summary = summarizeQualityGate(gate);
      assert.equal(summary.passed, true);
      assert.equal(summary.failedCount, 0);
    }
  });

  test('3. Quality gate mendeteksi XSS, aset eksternal, secret, file hilang, dan guard traversal yang rusak', () => {
    const project = sampleProject(SAMPLES[2], 0);
    const baseFiles = buildTemplateFiles({ project, client: { name: 'Klien', business_name: 'Usaha' } });

    const badJs = { ...baseFiles, 'public/app.js': `${baseFiles['public/app.js']}\n// document.body.innerHTML = value;` };
    const gateJs = runLocalQualityGate(badJs, { appType: 'catalog_order' });
    assert.equal(gateJs.passed, false);
    assert.ok(gateJs.checks.some((check) => check.id === 'xss-safe-rendering' && check.status === 'fail'));

    const badHtml = {
      ...baseFiles,
      'public/index.html': baseFiles['public/index.html'].replace(
        '</head>',
        '<link rel="stylesheet" href="https://cdn.example.com/style.css"></head>',
      ),
    };
    const gateHtml = runLocalQualityGate(badHtml, { appType: 'catalog_order' });
    assert.equal(gateHtml.passed, false);
    assert.ok(gateHtml.checks.some((check) => check.id === 'no-external-assets' && check.status === 'fail'));

    const fakeSecret = ['sk', 'test'.repeat(8)].join('-');
    const badReadme = { ...baseFiles, 'README.md': `${baseFiles['README.md']}\nToken: ${fakeSecret}\n` };
    const gateSecret = runLocalQualityGate(badReadme, { appType: 'catalog_order' });
    assert.equal(gateSecret.passed, false);
    assert.ok(gateSecret.checks.some((check) => check.id === 'no-secrets' && check.status === 'fail'));

    const missingFiles = { ...baseFiles };
    delete missingFiles['database/schema.sql'];
    const gateMissing = runLocalQualityGate(missingFiles, { appType: 'catalog_order' });
    assert.equal(gateMissing.passed, false);
    assert.ok(gateMissing.checks.some((check) => check.id === 'required-files' && check.status === 'fail'));

    const badBackend = {
      ...baseFiles,
      'backend/server.js': baseFiles['backend/server.js'].replace('startsWith(publicDir + path.sep)', 'startsWith("/")'),
    };
    const gateBackend = runLocalQualityGate(badBackend, { appType: 'catalog_order' });
    assert.equal(gateBackend.passed, false);
    assert.ok(gateBackend.checks.some((check) => check.id === 'path-traversal' && check.status === 'fail'));
  });

  test('4. Test bawaan setiap proyek hasil generator lokal benar-benar lulus', async () => {
    for (const [index, sample] of SAMPLES.entries()) {
      const project = sampleProject(sample, index);
      const files = buildTemplateFiles({ project, client: { name: 'Klien Uji', business_name: 'Usaha Uji' } });
      await withTempProject(files, async (dir) => {
        const childEnv = { ...process.env };
        delete childEnv.NODE_TEST_CONTEXT;
        const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tests/project.test.js'], {
          cwd: dir,
          env: childEnv,
          encoding: 'utf8',
          timeout: 20000,
        });
        assert.equal(
          result.status,
          0,
          `${sample.appType} test proyek gagal:\n${String(result.stdout || '').slice(-1500)}\n${String(result.stderr || '').slice(-800)}`,
        );
        assert.match(String(result.stdout || ''), /# pass 2/);
        assert.match(String(result.stdout || ''), /# fail 0/);
      });
    }
  });
});
