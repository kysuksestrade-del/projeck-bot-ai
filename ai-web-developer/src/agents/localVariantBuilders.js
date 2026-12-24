/**
 * Template aplikasi lokal tambahan (tanpa OpenAI):
 * catalog_order, booking, portfolio_blog, dashboard_crud.
 * Semua template memakai Node.js bawaan (tanpa dependency eksternal), aman dari XSS
 * (tanpa innerHTML), dan dilengkapi test proyek yang menguji backend.
 */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });
}

function buildVariantStyles() {
  return `:root {
  --navy: #0f172a;
  --ink: #1e293b;
  --muted: #64748b;
  --line: #e2e8f0;
  --bg: #f8fafc;
  --white: #ffffff;
  --primary: #2563eb;
  --primary-dark: #1d4ed8;
  --teal: #0d9488;
  --danger: #dc2626;
  --radius: 16px;
  --shadow: 0 14px 36px -18px rgba(15, 23, 42, 0.35);
  --font: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
}

* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: var(--font);
  color: var(--ink);
  background: var(--bg);
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}
img, svg { display: block; max-width: 100%; }
a { color: inherit; text-decoration: none; }
button, input, select, textarea { font: inherit; }
.container { width: min(1120px, calc(100% - 40px)); margin: 0 auto; }

.skip-link {
  position: absolute; left: -999px; top: 8px; z-index: 100;
  background: var(--navy); color: var(--white); padding: 10px 16px; border-radius: 8px;
}
.skip-link:focus { left: 12px; }

.site-header {
  position: sticky; top: 0; z-index: 50;
  background: rgba(255, 255, 255, 0.94);
  border-bottom: 1px solid var(--line);
  backdrop-filter: blur(10px);
}
.header-inner { display: flex; align-items: center; justify-content: space-between; gap: 18px; min-height: 68px; }
.brand { display: inline-flex; align-items: center; gap: 10px; font-weight: 700; color: var(--navy); }
.brand-mark {
  width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center;
  background: var(--primary); color: var(--white); font-size: 0.95rem;
}
.brand-name { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; font-size: 0.94rem; color: var(--muted); }
.nav a:hover, .nav a:focus-visible { color: var(--primary); }
.nav-cta {
  background: var(--navy); color: var(--white) !important; padding: 9px 16px; border-radius: 999px;
}

.hero { padding: 72px 0 48px; background: linear-gradient(160deg, #eff6ff 0%, #f8fafc 60%); }
.hero-grid { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 44px; align-items: center; }
.eyebrow {
  display: inline-flex; align-items: center; gap: 8px; font-size: 0.82rem; font-weight: 700;
  letter-spacing: 0.04em; text-transform: uppercase; color: var(--primary);
  background: #dbeafe; padding: 6px 12px; border-radius: 999px;
}
.hero h1 { margin: 18px 0 14px; font-size: clamp(2rem, 4.4vw, 3.2rem); line-height: 1.12; color: var(--navy); }
.hero h1 span { display: block; color: var(--primary); margin-top: 8px; }
.hero p { margin: 0 0 24px; color: var(--muted); font-size: 1.04rem; max-width: 60ch; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 12px; }
.hero-panel {
  background: var(--white); border: 1px solid var(--line); border-radius: 22px; padding: 26px;
  box-shadow: var(--shadow);
}
.hero-panel h2 { margin: 0 0 10px; color: var(--navy); font-size: 1.15rem; }
.hero-panel ul { margin: 0; padding-left: 20px; color: var(--muted); }
.hero-panel li { margin: 7px 0; }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 44px; padding: 10px 18px; border-radius: 12px; border: 1px solid transparent;
  font-weight: 700; cursor: pointer; transition: background 0.18s ease, transform 0.18s ease;
}
.btn:disabled { opacity: 0.65; cursor: not-allowed; }
.btn-primary { background: var(--primary); color: var(--white); }
.btn-primary:hover:not(:disabled) { background: var(--primary-dark); }
.btn-ghost { background: var(--white); color: var(--navy); border-color: var(--line); }
.btn-danger { background: #fee2e2; color: #991b1b; }
.btn-sm { min-height: 34px; padding: 6px 12px; font-size: 0.86rem; border-radius: 9px; }
.btn-block { width: 100%; }

.section { padding: 62px 0; }
.section-alt { background: var(--white); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.section-head { max-width: 680px; margin-bottom: 30px; }
.section-kicker { color: var(--primary); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
.section-head h2, .section-title { margin: 8px 0 10px; color: var(--navy); font-size: clamp(1.5rem, 2.6vw, 2.1rem); line-height: 1.22; }
.subheading { margin: 0 0 12px; color: var(--navy); font-size: 1.15rem; line-height: 1.3; }
.field-compact { margin: 0; }
.section-head p { margin: 0; color: var(--muted); }

.cards-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.card {
  background: var(--white); border: 1px solid var(--line); border-radius: var(--radius);
  padding: 22px; box-shadow: 0 6px 20px -16px rgba(15, 23, 42, 0.35);
}
.card h3 { margin: 0 0 8px; color: var(--navy); font-size: 1.08rem; }
.card p { margin: 0; color: var(--muted); }
.card-tag {
  display: inline-block; font-size: 0.76rem; font-weight: 700; color: var(--teal);
  background: #ccfbf1; padding: 4px 10px; border-radius: 999px; margin-bottom: 12px;
}
.card-featured { border-color: #bfdbfe; background: linear-gradient(180deg, #ffffff, #eff6ff); }

.steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; counter-reset: step; }
.step { background: var(--white); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px; }
.step-number {
  width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center;
  background: var(--navy); color: var(--white); font-weight: 700; margin-bottom: 12px;
}
.step h3 { margin: 0 0 6px; font-size: 1.02rem; color: var(--navy); }
.step p { margin: 0; color: var(--muted); }

.form-layout { display: grid; grid-template-columns: 0.85fr 1.15fr; gap: 32px; align-items: start; }
.form-card {
  background: var(--white); border: 1px solid var(--line); border-radius: 20px; padding: 24px;
  box-shadow: var(--shadow);
}
.field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
.field label { font-size: 0.9rem; font-weight: 700; color: var(--navy); }
.field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
input[type="text"], input[type="email"], input[type="number"], input[type="date"], input[type="time"], input[type="search"], select, textarea {
  width: 100%; min-height: 44px; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 10px;
  background: var(--white); color: var(--ink);
}
textarea { min-height: 110px; resize: vertical; }
input:focus-visible, select:focus-visible, textarea:focus-visible, .btn:focus-visible, a:focus-visible {
  outline: 3px solid rgba(37, 99, 235, 0.35); outline-offset: 2px;
}
.form-status { min-height: 24px; margin: 12px 0 0; font-size: 0.92rem; color: var(--muted); }
.form-status.success { color: #047857; font-weight: 600; }
.form-status.error { color: #b91c1c; font-weight: 600; }
.hint { color: var(--muted); font-size: 0.86rem; }

.stats-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-bottom: 24px; }
.stat-card { background: var(--white); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 20px; }
.stat-label { color: var(--muted); font-size: 0.85rem; }
.stat-value { color: var(--navy); font-size: 1.7rem; font-weight: 800; line-height: 1.25; }

.toolbar { display: grid; grid-template-columns: 1fr 190px; gap: 12px; margin-bottom: 16px; }
.item-list, .article-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.item-row {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 14px;
  background: var(--white); border: 1px solid var(--line); border-radius: 14px; padding: 16px;
}
.item-row.done .item-title { text-decoration: line-through; color: var(--muted); }
.item-main { min-width: 0; }
.item-title { font-weight: 700; color: var(--navy); overflow-wrap: anywhere; }
.item-meta { color: var(--muted); font-size: 0.86rem; margin-top: 4px; overflow-wrap: anywhere; }
.item-actions { display: flex; gap: 8px; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end; }
.empty-state {
  border: 1px dashed #cbd5e1; border-radius: 14px; padding: 22px; text-align: center; color: var(--muted);
  background: var(--white);
}

.site-footer { padding: 26px 0; border-top: 1px solid var(--line); background: var(--white); color: var(--muted); font-size: 0.9rem; }
.footer-inner { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; }

@media (max-width: 920px) {
  .hero-grid, .form-layout { grid-template-columns: 1fr; }
  .cards-grid, .steps { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 640px) {
  .container { width: min(100% - 28px, 1120px); }
  .header-inner { align-items: flex-start; padding: 12px 0; flex-direction: column; }
  .nav { gap: 12px; font-size: 0.88rem; }
  .hero { padding: 44px 0 34px; }
  .section { padding: 42px 0; }
  .cards-grid, .steps, .stats-grid, .field-row, .toolbar { grid-template-columns: 1fr; }
  .item-row { flex-direction: column; }
  .item-actions { justify-content: flex-start; }
}
`;
}

function buildPageShell({ title, description, brandName, navHtml, bodyHtml, year, slug, script = './app.js' }) {
  const safeBrand = escapeHtml(brandName);
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="theme-color" content="#0f172a">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./styles.css">
</head>
<body>
  <a class="skip-link" href="#konten">Lewati ke konten utama</a>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#beranda" aria-label="${safeBrand} - beranda">
        <span class="brand-mark" aria-hidden="true">${escapeHtml(String(brandName).trim().charAt(0).toUpperCase() || 'W')}</span>
        <span class="brand-name">${safeBrand}</span>
      </a>
      <nav class="nav" aria-label="Navigasi utama">
        ${navHtml}
      </nav>
    </div>
  </header>
  <main id="konten">
${bodyHtml}
  </main>
  <footer class="site-footer">
    <div class="container footer-inner">
      <span>&copy; <span id="year">${year}</span> ${safeBrand}. Seluruh hak cipta dilindungi.</span>
      <span>Proyek: ${escapeHtml(slug)}</span>
    </div>
  </footer>
  <script src="${script}" defer></script>
</body>
</html>
`;
}

function buildVariantPackage({ project, description }) {
  return `${JSON.stringify(
    {
      name: project.slug,
      version: '1.0.0',
      private: true,
      description,
      type: 'module',
      scripts: {
        start: 'node backend/server.js',
        test: 'node --test',
      },
      engines: { node: '>=20.0.0' },
    },
    null,
    2,
  )}\n`;
}

function buildContactMessagesSql() {
  return `CREATE TABLE IF NOT EXISTS contact_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  message TEXT NOT NULL,
  status ENUM('new', 'read', 'replied', 'archived') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_contact_messages_status (status),
  KEY idx_contact_messages_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
}

function buildVariantSchema({ project, headerNote, note, extraTableSql = '' }) {
  const dbName = project.slug.replace(/-/g, '_');
  return `-- Schema database: ${project.name}
-- ${headerNote}
-- Dibuat: ${new Date().toISOString().slice(0, 10)}

CREATE DATABASE IF NOT EXISTS \`${dbName}\`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE \`${dbName}\`;

${buildContactMessagesSql()}
${extraTableSql}
-- Catatan: ${note}
`;
}

function buildVariantReadme({ project, client, appName, description, features, storage, tableNote }) {
  return `# ${appName}

${description}

- Client: ${client.name || client.business_name || client.wa_phone || '-'}
- Slug proyek: ${project.slug}

## Fitur

${features.map((item) => `- ${item}`).join('\n')}

## Menjalankan website

    npm start

Lalu buka http://localhost:3000

## Menjalankan test

    npm test

## Struktur

- public/index.html - halaman utama
- public/styles.css - tampilan responsif
- public/app.js - interaksi, validasi, dan pengiriman data
- backend/server.js - server HTTP Node.js tanpa dependency eksternal (GET /api/health, POST /api/contact)
- database/schema.sql - schema database MySQL
- tests/project.test.js - pengujian frontend dan backend

## Penyimpanan data

${storage}

${tableNote}

## Deployment

Lihat deploy/DEPLOYMENT.md untuk langkah deployment. Deployment production memerlukan persetujuan admin.
`;
}

function buildVariantTest({ appName, htmlMarkers = [], scriptMarkers = [], title }) {
  const nameLiteral = JSON.stringify(appName);
  return `import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer, projectRoot } from '../backend/server.js';

test(${JSON.stringify(title || 'aset frontend tersedia dan memuat identitas')}, async () => {
  const html = await fs.readFile(path.join(projectRoot, 'public', 'index.html'), 'utf8');
  const css = await fs.readFile(path.join(projectRoot, 'public', 'styles.css'), 'utf8');
  const script = await fs.readFile(path.join(projectRoot, 'public', 'app.js'), 'utf8');

  assert.match(html, /<title>/);
  assert.ok(html.includes(${nameLiteral}));
  assert.ok(html.includes('./styles.css'));
  assert.ok(html.includes('./app.js'));
  assert.ok(css.includes('@media'));
  assert.doesNotMatch(script, /innerHTML/);
  for (const marker of ${JSON.stringify(htmlMarkers)}) {
    assert.ok(html.includes(marker), 'HTML harus memuat ' + marker);
  }
  for (const marker of ${JSON.stringify(scriptMarkers)}) {
    assert.ok(script.includes(marker), 'JS harus memuat ' + marker);
  }
});

test('backend menyajikan website, health check, validasi kontak, dan guard path traversal', async (t) => {
  const tempFile = path.join(os.tmpdir(), 'aiwd-contact-' + randomUUID() + '.json');
  process.env.CONTACT_DATA_FILE = tempFile;

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempFile, { force: true });
    delete process.env.CONTACT_DATA_FILE;
  });

  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const health = await fetch(baseUrl + '/api/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');

  const home = await fetch(baseUrl + '/');
  assert.equal(home.status, 200);
  assert.ok((await home.text()).includes(${nameLiteral}));

  const valid = await fetch(baseUrl + '/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Pengunjung Uji',
      email: 'pengunjung@example.com',
      message: 'Saya ingin mengetahui informasi lebih lanjut.',
    }),
  });
  assert.equal(valid.status, 201);
  assert.equal((await valid.json()).success, true);
  const saved = JSON.parse(await fs.readFile(tempFile, 'utf8'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].email, 'pengunjung@example.com');

  const invalid = await fetch(baseUrl + '/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'A', email: 'bukan-email', message: 'pendek' }),
  });
  assert.equal(invalid.status, 422);

  const traversal = await fetch(baseUrl + '/..%2fbackend%2fserver.js');
  assert.equal(traversal.status, 400);

  const missing = await fetch(baseUrl + '/halaman-tidak-ada');
  assert.equal(missing.status, 404);
});
`;
}

const CONTACT_FETCH_HELPER_JS = `  function resolveContactEndpoint() {
    var segments = window.location.pathname.split('/').filter(Boolean);
    if (segments[0] === 'preview' && segments[1]) {
      return '/api/preview/' + encodeURIComponent(segments[1]) + '/contact';
    }
    return '/api/contact';
  }

  function submitContact(payload) {
    return fetch(resolveContactEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (result) {
      if (!result.ok) {
        throw new Error(result.data && result.data.message ? result.data.message : 'Data belum berhasil dikirim.');
      }
      return result.data;
    });
  }
`;

// ---------------------------------------------------------------------------
// 1. Katalog produk & pemesanan
// ---------------------------------------------------------------------------
function buildCatalogHtml({ appName, description, yearTarget, slug }) {
  const safeName = escapeHtml(appName);
  const safeDesc = escapeHtml(description);
  const body = `    <section class="hero" id="beranda">
      <div class="container hero-grid">
        <div>
          <span class="eyebrow">Katalog &amp; Pemesanan</span>
          <h1>${safeName}<span>Pilih produk, kirim pesanan dengan mudah</span></h1>
          <p>${safeDesc}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#katalog">Lihat Katalog</a>
            <a class="btn btn-ghost" href="#pesan">Buat Pesanan</a>
          </div>
        </div>
        <div class="hero-panel">
          <h2>Alur pemesanan</h2>
          <ul>
            <li>Pilih produk atau paket yang diminati</li>
            <li>Isi formulir pesanan dengan data yang benar</li>
            <li>Tim akan mengonfirmasi harga, stok, dan pengiriman</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="section" id="katalog">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Katalog</span>
          <h2>Produk yang dapat dipesan</h2>
          <p>Harga dan ketersediaan dikonfirmasi langsung oleh tim agar informasi selalu akurat.</p>
        </div>
        <div class="cards-grid">
          <article class="card">
            <span class="card-tag">Pilihan</span>
            <h3>Produk Pilihan</h3>
            <p>Hubungi kami untuk detail produk unggulan, varian, dan harga terbaru.</p>
          </article>
          <article class="card card-featured">
            <span class="card-tag">Terbaru</span>
            <h3>Produk Terbaru</h3>
            <p>Tanyakan ketersediaan produk terbaru dan estimasi waktu pengiriman.</p>
          </article>
          <article class="card">
            <span class="card-tag">Paket</span>
            <h3>Paket Khusus</h3>
            <p>Sampaikan kebutuhan jumlah atau paket khusus melalui formulir pesanan.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section section-alt" id="cara">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Cara pesan</span>
          <h2>Tiga langkah sederhana</h2>
        </div>
        <div class="steps">
          <article class="step"><div class="step-number">1</div><h3>Pilih produk</h3><p>Tentukan produk atau paket yang Anda minati dari katalog.</p></article>
          <article class="step"><div class="step-number">2</div><h3>Isi formulir</h3><p>Lengkapi nama, email, produk, jumlah, dan catatan kebutuhan.</p></article>
          <article class="step"><div class="step-number">3</div><h3>Konfirmasi</h3><p>Tim menghubungi Anda untuk konfirmasi harga, stok, dan pembayaran.</p></article>
        </div>
      </div>
    </section>

    <section class="section" id="pesan">
      <div class="container form-layout">
        <div>
          <span class="section-kicker">Formulir pesanan</span>
          <h2 class="section-title">Kirim permintaan pesanan</h2>
          <p class="hint">Website tidak menampilkan harga otomatis. Tim akan mengonfirmasi detail pesanan Anda melalui email.</p>
        </div>
        <form class="form-card" id="order-form" novalidate>
          <div class="field-row">
            <div class="field">
              <label for="order-name">Nama lengkap</label>
              <input id="order-name" name="name" type="text" autocomplete="name" required minlength="2" maxlength="100">
            </div>
            <div class="field">
              <label for="order-email">Email</label>
              <input id="order-email" name="email" type="email" autocomplete="email" required maxlength="190">
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="order-product">Produk yang diminati</label>
              <input id="order-product" name="product" type="text" required minlength="2" maxlength="120" placeholder="Contoh: Produk Pilihan">
            </div>
            <div class="field">
              <label for="order-quantity">Jumlah</label>
              <input id="order-quantity" name="quantity" type="number" min="1" max="999" step="1" value="1" required>
            </div>
          </div>
          <div class="field">
            <label for="order-note">Catatan tambahan</label>
            <textarea id="order-note" name="note" maxlength="1000" placeholder="Varian, ukuran, alamat pengiriman, atau pertanyaan lain"></textarea>
          </div>
          <button class="btn btn-primary btn-block" id="order-submit" type="submit">Kirim Pesanan</button>
          <p class="form-status" id="order-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </section>`;
  return buildPageShell({
    title: `${appName} - Katalog & Pemesanan`,
    description: `${appName}: lihat katalog produk dan kirim permintaan pesanan secara online.`,
    brandName: appName,
    navHtml: '<a href="#beranda">Beranda</a><a href="#katalog">Katalog</a><a href="#cara">Cara Pesan</a><a class="nav-cta" href="#pesan">Pesan</a>',
    bodyHtml: body,
    year: yearTarget,
    slug,
  });
}

function buildCatalogAppJs() {
  return `(function () {
  'use strict';

  var form = document.getElementById('order-form');
  var statusNode = document.getElementById('order-status');
  var submitButton = document.getElementById('order-submit');
  var yearNode = document.getElementById('year');
  if (yearNode) yearNode.textContent = String(new Date().getFullYear());

${CONTACT_FETCH_HELPER_JS}
  function setStatus(message, type) {
    if (!statusNode) return;
    statusNode.textContent = message || '';
    statusNode.className = 'form-status' + (type ? ' ' + type : '');
  }

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = form.elements.name.value.trim();
      var email = form.elements.email.value.trim();
      var product = form.elements.product.value.trim();
      var quantity = Math.round(Number(form.elements.quantity.value));
      var note = form.elements.note.value.trim();

      if (name.length < 2) { setStatus('Nama minimal 2 karakter.', 'error'); form.elements.name.focus(); return; }
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) { setStatus('Masukkan alamat email yang valid.', 'error'); form.elements.email.focus(); return; }
      if (product.length < 2) { setStatus('Nama produk minimal 2 karakter.', 'error'); form.elements.product.focus(); return; }
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) { setStatus('Jumlah harus antara 1 sampai 999.', 'error'); form.elements.quantity.focus(); return; }

      var message = 'Pesanan produk: ' + product + ' | Jumlah: ' + quantity + ' | Catatan: ' + (note || '-');
      submitButton.disabled = true;
      setStatus('Mengirim pesanan...', '');
      submitContact({ name: name, email: email, message: message })
        .then(function () {
          form.reset();
          form.elements.quantity.value = '1';
          setStatus('Pesanan berhasil dikirim. Tim akan mengonfirmasi harga dan ketersediaan.', 'success');
        })
        .catch(function (error) {
          setStatus(error.message || 'Pesanan belum berhasil dikirim. Silakan coba lagi.', 'error');
        })
        .finally(function () { submitButton.disabled = false; });
    });
  }
})();
`;
}

function buildCatalogOrderFiles({ project, client, backendSource }) {
  const appName = String(project.name || client.business_name || 'Katalog Produk').trim();
  const description = String(project.description || '').trim() || `Katalog produk ${appName} dengan formulir pemesanan online.`;
  const extraTable = `CREATE TABLE IF NOT EXISTS order_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  product VARCHAR(120) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  note TEXT NULL,
  status ENUM('new', 'confirmed', 'processed', 'cancelled') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_order_requests_status (status),
  KEY idx_order_requests_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
  return {
    'package.json': buildVariantPackage({ project, description }),
    'README.md': buildVariantReadme({
      project,
      client,
      appName,
      description,
      features: [
        'Halaman katalog produk responsif',
        'Formulir pemesanan dengan validasi nama, email, produk, dan jumlah',
        'Permintaan pesanan tersimpan melalui backend',
        'Tidak menampilkan harga/stok palsu; konfirmasi dilakukan tim',
      ],
      storage: 'Permintaan pesanan disimpan di data/messages.json melalui POST /api/contact (lokasi dapat diubah lewat CONTACT_DATA_FILE).',
      tableNote: 'Tabel `order_requests` di database/schema.sql disiapkan untuk migrasi ke MySQL.',
    }),
    'public/index.html': buildCatalogHtml({ appName, description, yearTarget: new Date().getFullYear(), slug: project.slug }),
    'public/styles.css': buildVariantStyles(),
    'public/app.js': buildCatalogAppJs(),
    'backend/server.js': backendSource,
    'database/schema.sql': buildVariantSchema({
      project,
      headerNote: 'Katalog produk dan permintaan pemesanan',
      note: 'backend bawaan menyimpan pesan ke data/messages.json; tabel di atas siap dipakai untuk migrasi MySQL.',
      extraTableSql: extraTable,
    }),
    'tests/project.test.js': buildVariantTest({
      appName,
      title: 'aset katalog tersedia dan formulir pesanan lengkap',
      htmlMarkers: ['id="order-form"', 'name="product"', 'name="quantity"', 'id="order-status"', 'Katalog'],
      scriptMarkers: ['resolveContactEndpoint', 'order-form', 'Pesanan produk:', 'submitContact'],
    }),
  };
}

// ---------------------------------------------------------------------------
// 2. Booking / reservasi
// ---------------------------------------------------------------------------
function buildBookingHtml({ appName, description, yearTarget, slug }) {
  const safeName = escapeHtml(appName);
  const safeDesc = escapeHtml(description);
  const body = `    <section class="hero" id="beranda">
      <div class="container hero-grid">
        <div>
          <span class="eyebrow">Reservasi Online</span>
          <h1>${safeName}<span>Atur jadwal kunjungan atau layanan Anda</span></h1>
          <p>${safeDesc}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#booking">Buat Reservasi</a>
            <a class="btn btn-ghost" href="#layanan">Lihat Layanan</a>
          </div>
        </div>
        <div class="hero-panel">
          <h2>Informasi reservasi</h2>
          <ul>
            <li>Pilih layanan, tanggal, dan jam yang diinginkan</li>
            <li>Permintaan tercatat dan dikonfirmasi oleh tim</li>
            <li>Tidak ada pembayaran otomatis di halaman ini</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="section" id="layanan">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Layanan</span>
          <h2>Layanan yang dapat direservasi</h2>
          <p>Sampaikan jenis layanan yang Anda butuhkan, tim akan mengonfirmasi ketersediaan jadwal.</p>
        </div>
        <div class="cards-grid">
          <article class="card"><span class="card-tag">Konsultasi</span><h3>Konsultasi Awal</h3><p>Diskusikan kebutuhan Anda bersama tim sebelum menentukan layanan.</p></article>
          <article class="card card-featured"><span class="card-tag">Layanan Utama</span><h3>Layanan Utama</h3><p>Pilih layanan inti yang tersedia dan tentukan jadwal yang diinginkan.</p></article>
          <article class="card"><span class="card-tag">Tindak Lanjut</span><h3>Tindak Lanjut</h3><p>Jadwalkan pertemuan lanjutan atau verifikasi setelah layanan sebelumnya.</p></article>
        </div>
      </div>
    </section>

    <section class="section section-alt" id="alur">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Alur reservasi</span>
          <h2>Mudah dan transparan</h2>
        </div>
        <div class="steps">
          <article class="step"><div class="step-number">1</div><h3>Isi formulir</h3><p>Masukkan data diri, layanan, tanggal, dan jam yang diinginkan.</p></article>
          <article class="step"><div class="step-number">2</div><h3>Konfirmasi tim</h3><p>Tim memeriksa ketersediaan jadwal dan menghubungi Anda.</p></article>
          <article class="step"><div class="step-number">3</div><h3>Datang sesuai jadwal</h3><p>Jadwal yang sudah dikonfirmasi siap ditindaklanjuti.</p></article>
        </div>
      </div>
    </section>

    <section class="section" id="booking">
      <div class="container form-layout">
        <div>
          <span class="section-kicker">Formulir booking</span>
          <h2 class="section-title">Ajukan reservasi jadwal</h2>
          <p class="hint">Permintaan reservasi belum berarti jadwal terkonfirmasi sampai tim menghubungi Anda.</p>
        </div>
        <form class="form-card" id="booking-form" novalidate>
          <div class="field-row">
            <div class="field">
              <label for="booking-name">Nama lengkap</label>
              <input id="booking-name" name="name" type="text" autocomplete="name" required minlength="2" maxlength="100">
            </div>
            <div class="field">
              <label for="booking-email">Email</label>
              <input id="booking-email" name="email" type="email" autocomplete="email" required maxlength="190">
            </div>
          </div>
          <div class="field">
            <label for="booking-service">Layanan / keperluan</label>
            <input id="booking-service" name="service" type="text" required minlength="2" maxlength="120" placeholder="Contoh: Konsultasi awal">
          </div>
          <div class="field-row">
            <div class="field">
              <label for="booking-date">Tanggal</label>
              <input id="booking-date" name="date" type="date" required>
            </div>
            <div class="field">
              <label for="booking-time">Jam</label>
              <input id="booking-time" name="time" type="time" required>
            </div>
          </div>
          <div class="field">
            <label for="booking-note">Catatan</label>
            <textarea id="booking-note" name="note" maxlength="1000" placeholder="Kebutuhan khusus atau informasi tambahan"></textarea>
          </div>
          <button class="btn btn-primary btn-block" id="booking-submit" type="submit">Kirim Permintaan Reservasi</button>
          <p class="form-status" id="booking-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </section>`;
  return buildPageShell({
    title: `${appName} - Reservasi & Booking Jadwal`,
    description: `${appName}: ajukan reservasi layanan dengan memilih tanggal, jam, dan jenis layanan.`,
    brandName: appName,
    navHtml: '<a href="#beranda">Beranda</a><a href="#layanan">Layanan</a><a href="#alur">Alur</a><a class="nav-cta" href="#booking">Booking</a>',
    bodyHtml: body,
    year: yearTarget,
    slug,
  });
}

function buildBookingAppJs() {
  return `(function () {
  'use strict';

  var form = document.getElementById('booking-form');
  var statusNode = document.getElementById('booking-status');
  var submitButton = document.getElementById('booking-submit');
  var dateInput = document.getElementById('booking-date');
  var yearNode = document.getElementById('year');
  if (yearNode) yearNode.textContent = String(new Date().getFullYear());

  function todayIso() {
    var now = new Date();
    var offset = now.getTimezoneOffset();
    return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
  }
  if (dateInput) dateInput.min = todayIso();

${CONTACT_FETCH_HELPER_JS}
  function setStatus(message, type) {
    if (!statusNode) return;
    statusNode.textContent = message || '';
    statusNode.className = 'form-status' + (type ? ' ' + type : '');
  }

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = form.elements.name.value.trim();
      var email = form.elements.email.value.trim();
      var service = form.elements.service.value.trim();
      var date = form.elements.date.value;
      var time = form.elements.time.value;
      var note = form.elements.note.value.trim();

      if (name.length < 2) { setStatus('Nama minimal 2 karakter.', 'error'); form.elements.name.focus(); return; }
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) { setStatus('Masukkan alamat email yang valid.', 'error'); form.elements.email.focus(); return; }
      if (service.length < 2) { setStatus('Layanan atau keperluan minimal 2 karakter.', 'error'); form.elements.service.focus(); return; }
      if (!date) { setStatus('Tanggal reservasi wajib diisi.', 'error'); form.elements.date.focus(); return; }
      if (date < todayIso()) { setStatus('Tanggal reservasi tidak boleh di masa lalu.', 'error'); form.elements.date.focus(); return; }
      if (!time) { setStatus('Jam reservasi wajib diisi.', 'error'); form.elements.time.focus(); return; }

      var message = 'Reservasi: layanan=' + service + ' | tanggal=' + date + ' | jam=' + time + ' | catatan=' + (note || '-');
      submitButton.disabled = true;
      setStatus('Mengirim permintaan reservasi...', '');
      submitContact({ name: name, email: email, message: message })
        .then(function () {
          form.reset();
          if (dateInput) dateInput.min = todayIso();
          setStatus('Permintaan reservasi terkirim. Tim akan mengonfirmasi ketersediaan jadwal.', 'success');
        })
        .catch(function (error) {
          setStatus(error.message || 'Reservasi belum berhasil dikirim. Silakan coba lagi.', 'error');
        })
        .finally(function () { submitButton.disabled = false; });
    });
  }
})();
`;
}

function buildBookingFiles({ project, client, backendSource }) {
  const appName = String(project.name || client.business_name || 'Reservasi Layanan').trim();
  const description = String(project.description || '').trim() || `Formulir reservasi online untuk ${appName}.`;
  const extraTable = `CREATE TABLE IF NOT EXISTS booking_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  service VARCHAR(120) NOT NULL,
  booking_date DATE NOT NULL,
  booking_time TIME NOT NULL,
  note TEXT NULL,
  status ENUM('requested', 'confirmed', 'done', 'cancelled') NOT NULL DEFAULT 'requested',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_booking_requests_date (booking_date),
  KEY idx_booking_requests_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
  return {
    'package.json': buildVariantPackage({ project, description }),
    'README.md': buildVariantReadme({
      project,
      client,
      appName,
      description,
      features: [
        'Halaman layanan dan alur reservasi responsif',
        'Formulir booking dengan validasi nama, email, layanan, tanggal, dan jam',
        'Tanggal masa lalu ditolak di sisi klien',
        'Permintaan reservasi tersimpan melalui backend',
      ],
      storage: 'Permintaan reservasi disimpan di data/messages.json melalui POST /api/contact (lokasi dapat diubah lewat CONTACT_DATA_FILE).',
      tableNote: 'Tabel `booking_requests` di database/schema.sql disiapkan untuk migrasi ke MySQL.',
    }),
    'public/index.html': buildBookingHtml({ appName, description, yearTarget: new Date().getFullYear(), slug: project.slug }),
    'public/styles.css': buildVariantStyles(),
    'public/app.js': buildBookingAppJs(),
    'backend/server.js': backendSource,
    'database/schema.sql': buildVariantSchema({
      project,
      headerNote: 'Reservasi / booking jadwal layanan',
      note: 'backend bawaan menyimpan pesan ke data/messages.json; tabel di atas siap dipakai untuk migrasi MySQL.',
      extraTableSql: extraTable,
    }),
    'tests/project.test.js': buildVariantTest({
      appName,
      title: 'aset booking tersedia dan formulir reservasi lengkap',
      htmlMarkers: ['id="booking-form"', 'name="date"', 'name="time"', 'name="service"', 'id="booking-status"'],
      scriptMarkers: ['resolveContactEndpoint', 'booking-form', 'Reservasi: layanan=', 'tidak boleh di masa lalu'],
    }),
  };
}

// ---------------------------------------------------------------------------
// 3. Portofolio & blog artikel
// ---------------------------------------------------------------------------
function buildPortfolioHtml({ appName, description, yearTarget, slug }) {
  const safeName = escapeHtml(appName);
  const safeDesc = escapeHtml(description);
  const body = `    <section class="hero" id="beranda">
      <div class="container hero-grid">
        <div>
          <span class="eyebrow">Portofolio &amp; Artikel</span>
          <h1>${safeName}<span>Karya, pengalaman, dan tulisan pilihan</span></h1>
          <p>${safeDesc}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#portofolio">Lihat Portofolio</a>
            <a class="btn btn-ghost" href="#artikel">Baca Artikel</a>
          </div>
        </div>
        <div class="hero-panel">
          <h2>Ruang lingkup karya</h2>
          <ul>
            <li>Website dan aplikasi web</li>
            <li>Desain visual dan identitas</li>
            <li>Konten, dokumentasi, dan publikasi</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="section" id="portofolio">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Portofolio</span>
          <h2>Bidang karya yang dapat ditampilkan</h2>
          <p>Bagian ini dapat disesuaikan dengan karya nyata dan data yang diberikan pemilik website.</p>
        </div>
        <div class="cards-grid">
          <article class="card"><span class="card-tag">Web</span><h3>Website &amp; Aplikasi</h3><p>Landing page, company profile, aplikasi web, dan dashboard yang responsif.</p></article>
          <article class="card card-featured"><span class="card-tag">Visual</span><h3>Desain &amp; Branding</h3><p>Identitas visual, materi promosi, dan tampilan antarmuka yang konsisten.</p></article>
          <article class="card"><span class="card-tag">Konten</span><h3>Konten &amp; Dokumentasi</h3><p>Artikel, dokumentasi produk, dan publikasi digital yang mudah dibaca.</p></article>
        </div>
      </div>
    </section>

    <section class="section section-alt" id="artikel">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Artikel</span>
          <h2>Tulis dan kelola artikel di perangkat ini</h2>
          <p>Artikel disimpan di localStorage browser sehingga tidak memerlukan login atau database.</p>
        </div>
        <div class="form-layout">
          <form class="form-card" id="article-form" novalidate>
            <div class="field">
              <label for="article-title">Judul artikel</label>
              <input id="article-title" name="title" type="text" required minlength="3" maxlength="120">
            </div>
            <div class="field">
              <label for="article-content">Isi artikel</label>
              <textarea id="article-content" name="content" required minlength="10" maxlength="2000"></textarea>
            </div>
            <button class="btn btn-primary btn-block" id="article-submit" type="submit">Simpan Artikel</button>
            <p class="form-status" id="article-status" role="status" aria-live="polite"></p>
          </form>
          <div>
            <h3 class="section-title" style="font-size:1.15rem">Daftar Artikel</h3>
            <ul class="article-list" id="article-list"></ul>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="kontak">
      <div class="container form-layout">
        <div>
          <span class="section-kicker">Kontak</span>
          <h2 class="section-title">Hubungi pemilik website</h2>
          <p class="hint">Kirim pesan melalui formulir, data akan tersimpan di backend.</p>
        </div>
        <form class="form-card" id="contact-form" novalidate>
          <div class="field-row">
            <div class="field">
              <label for="contact-name">Nama lengkap</label>
              <input id="contact-name" name="name" type="text" autocomplete="name" required minlength="2" maxlength="100">
            </div>
            <div class="field">
              <label for="contact-email">Email</label>
              <input id="contact-email" name="email" type="email" autocomplete="email" required maxlength="190">
            </div>
          </div>
          <div class="field">
            <label for="contact-message">Pesan</label>
            <textarea id="contact-message" name="message" required minlength="10" maxlength="2000"></textarea>
          </div>
          <button class="btn btn-primary btn-block" id="contact-submit" type="submit">Kirim Pesan</button>
          <p class="form-status" id="contact-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </section>`;
  void safeName;
  return buildPageShell({
    title: `${appName} - Portofolio & Artikel`,
    description: `${appName}: portofolio karya dan artikel yang dapat dikelola langsung di browser.`,
    brandName: appName,
    navHtml: '<a href="#beranda">Beranda</a><a href="#portofolio">Portofolio</a><a href="#artikel">Artikel</a><a class="nav-cta" href="#kontak">Kontak</a>',
    bodyHtml: body,
    year: yearTarget,
    slug,
  }).replace('style="font-size:1.15rem"', 'class="subheading"');
}

function buildPortfolioAppJs() {
  return `(function () {
  'use strict';

  var STORAGE_KEY = 'portfolio-artikel-v1';
  var yearNode = document.getElementById('year');
  if (yearNode) yearNode.textContent = String(new Date().getFullYear());

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'article-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function loadArticles() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (item) {
        return item && typeof item.title === 'string' && typeof item.content === 'string';
      }).map(function (item) {
        return { id: String(item.id || makeId()), title: item.title, content: item.content, createdAt: String(item.createdAt || '') };
      });
    } catch (error) {
      return [];
    }
  }

  function persistArticles(items) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      return true;
    } catch (error) {
      return false;
    }
  }

  var articles = loadArticles();
  var articleForm = document.getElementById('article-form');
  var articleList = document.getElementById('article-list');
  var articleStatus = document.getElementById('article-status');

  function setArticleStatus(message, type) {
    if (!articleStatus) return;
    articleStatus.textContent = message || '';
    articleStatus.className = 'form-status' + (type ? ' ' + type : '');
  }

  function renderArticles() {
    if (!articleList) return;
    articleList.replaceChildren();
    if (!articles.length) {
      var empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = 'Belum ada artikel. Tulis artikel pertama melalui formulir di samping.';
      articleList.appendChild(empty);
      return;
    }
    var sorted = articles.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    sorted.forEach(function (article) {
      var item = document.createElement('li');
      item.className = 'item-row';
      var main = document.createElement('div');
      main.className = 'item-main';
      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = article.title;
      var content = document.createElement('div');
      content.className = 'item-meta';
      content.textContent = article.content;
      main.appendChild(title);
      main.appendChild(content);
      var actions = document.createElement('div');
      actions.className = 'item-actions';
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-danger btn-sm';
      remove.setAttribute('data-delete-article', article.id);
      remove.textContent = 'Hapus';
      actions.appendChild(remove);
      item.appendChild(main);
      item.appendChild(actions);
      articleList.appendChild(item);
    });
  }

  if (articleForm) {
    articleForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var title = articleForm.elements.title.value.trim();
      var content = articleForm.elements.content.value.trim();
      if (title.length < 3) { setArticleStatus('Judul artikel minimal 3 karakter.', 'error'); articleForm.elements.title.focus(); return; }
      if (content.length < 10) { setArticleStatus('Isi artikel minimal 10 karakter.', 'error'); articleForm.elements.content.focus(); return; }
      articles.push({ id: makeId(), title: title, content: content, createdAt: new Date().toISOString() });
      if (!persistArticles(articles)) {
        articles.pop();
        setArticleStatus('Artikel gagal disimpan karena penyimpanan browser tidak tersedia.', 'error');
        return;
      }
      articleForm.reset();
      renderArticles();
      setArticleStatus('Artikel berhasil disimpan di browser ini.', 'success');
    });
  }

  if (articleList) {
    articleList.addEventListener('click', function (event) {
      var button = event.target.closest('[data-delete-article]');
      if (!button) return;
      var id = button.getAttribute('data-delete-article');
      if (!window.confirm('Hapus artikel ini dari browser?')) return;
      articles = articles.filter(function (item) { return item.id !== id; });
      persistArticles(articles);
      renderArticles();
      setArticleStatus('Artikel berhasil dihapus.', 'info');
    });
  }

${CONTACT_FETCH_HELPER_JS}
  var contactForm = document.getElementById('contact-form');
  var contactStatus = document.getElementById('contact-status');
  var contactSubmit = document.getElementById('contact-submit');

  function setContactStatus(message, type) {
    if (!contactStatus) return;
    contactStatus.textContent = message || '';
    contactStatus.className = 'form-status' + (type ? ' ' + type : '');
  }

  if (contactForm) {
    contactForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = contactForm.elements.name.value.trim();
      var email = contactForm.elements.email.value.trim();
      var message = contactForm.elements.message.value.trim();
      if (name.length < 2) { setContactStatus('Nama minimal 2 karakter.', 'error'); contactForm.elements.name.focus(); return; }
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) { setContactStatus('Masukkan alamat email yang valid.', 'error'); contactForm.elements.email.focus(); return; }
      if (message.length < 10) { setContactStatus('Pesan minimal 10 karakter.', 'error'); contactForm.elements.message.focus(); return; }
      contactSubmit.disabled = true;
      setContactStatus('Mengirim pesan...', '');
      submitContact({ name: name, email: email, message: message })
        .then(function () {
          contactForm.reset();
          setContactStatus('Pesan berhasil dikirim dan akan segera ditindaklanjuti.', 'success');
        })
        .catch(function (error) {
          setContactStatus(error.message || 'Pesan belum berhasil dikirim. Silakan coba lagi.', 'error');
        })
        .finally(function () { contactSubmit.disabled = false; });
    });
  }

  renderArticles();
})();
`;
}

function buildPortfolioBlogFiles({ project, client, backendSource }) {
  const appName = String(project.name || client.business_name || 'Portofolio & Blog').trim();
  const description = String(project.description || '').trim() || `Portofolio dan blog artikel untuk ${appName}.`;
  const extraTable = `CREATE TABLE IF NOT EXISTS portfolio_articles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(150) NOT NULL,
  content TEXT NOT NULL,
  status ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'published',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_portfolio_articles_status (status),
  KEY idx_portfolio_articles_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
  return {
    'package.json': buildVariantPackage({ project, description }),
    'README.md': buildVariantReadme({
      project,
      client,
      appName,
      description,
      features: [
        'Halaman portofolio dengan kartu bidang karya',
        'Form tulis artikel dan daftar artikel lokal (localStorage)',
        'Hapus artikel dengan konfirmasi',
        'Formulir kontak tervalidasi yang tersimpan di backend',
      ],
      storage: 'Artikel disimpan di localStorage browser; pesan kontak disimpan di data/messages.json melalui POST /api/contact.',
      tableNote: 'Tabel `portfolio_articles` di database/schema.sql disiapkan untuk migrasi ke MySQL.',
    }),
    'public/index.html': buildPortfolioHtml({ appName, description, yearTarget: new Date().getFullYear(), slug: project.slug }),
    'public/styles.css': buildVariantStyles(),
    'public/app.js': buildPortfolioAppJs(),
    'backend/server.js': backendSource,
    'database/schema.sql': buildVariantSchema({
      project,
      headerNote: 'Portofolio dan blog artikel',
      note: 'backend bawaan menyimpan pesan kontak ke data/messages.json; artikel frontend memakai localStorage.',
      extraTableSql: extraTable,
    }),
    'tests/project.test.js': buildVariantTest({
      appName,
      title: 'aset portofolio/blog tersedia dan form artikel/kontak lengkap',
      htmlMarkers: ['id="portofolio"', 'id="article-form"', 'id="article-list"', 'id="contact-form"'],
      scriptMarkers: ['localStorage', 'article-form', 'data-delete-article', 'contact-form', 'resolveContactEndpoint'],
    }),
  };
}

// ---------------------------------------------------------------------------
// 4. Dashboard CRUD
// ---------------------------------------------------------------------------
function buildDashboardHtml({ appName, description, yearTarget, slug }) {
  const safeName = escapeHtml(appName);
  const safeDesc = escapeHtml(description);
  const body = `    <section class="hero" id="beranda">
      <div class="container hero-grid">
        <div>
          <span class="eyebrow">Dashboard CRUD</span>
          <h1>${safeName}<span>Kelola data dan tugas harian dengan rapi</span></h1>
          <p>${safeDesc}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="#kelola">Kelola Data</a>
            <a class="btn btn-ghost" href="#panduan">Panduan</a>
          </div>
        </div>
        <div class="hero-panel">
          <h2>Yang dapat dilakukan</h2>
          <ul>
            <li>Tambah data atau tugas baru</li>
            <li>Tandai selesai / aktifkan kembali</li>
            <li>Cari, filter, dan hapus data</li>
            <li>Data tersimpan di browser ini</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="section" id="kelola">
      <div class="container">
        <div class="stats-grid">
          <article class="stat-card"><div class="stat-label">Total Data</div><div class="stat-value" id="total-items">0</div></article>
          <article class="stat-card"><div class="stat-label">Aktif</div><div class="stat-value" id="active-items">0</div></article>
          <article class="stat-card"><div class="stat-label">Selesai</div><div class="stat-value" id="done-items">0</div></article>
        </div>
        <div class="form-layout">
          <form class="form-card" id="crud-form" novalidate>
            <span class="section-kicker">Tambah data</span>
            <h2 class="section-title" style="font-size:1.2rem">Data baru</h2>
            <div class="field">
              <label for="item-title">Judul / nama data</label>
              <input id="item-title" name="title" type="text" required minlength="2" maxlength="120">
            </div>
            <div class="field">
              <label for="item-category">Kategori</label>
              <input id="item-category" name="category" type="text" maxlength="60" placeholder="Contoh: Operasional">
            </div>
            <button class="btn btn-primary btn-block" id="crud-submit" type="submit">Tambah Data</button>
            <p class="form-status" id="crud-status" role="status" aria-live="polite"></p>
          </form>
          <div>
            <div class="toolbar">
              <div class="field" style="margin:0">
                <label for="search-items">Cari data</label>
                <input id="search-items" type="search" placeholder="Cari judul atau kategori">
              </div>
              <div class="field" style="margin:0">
                <label for="filter-items">Status</label>
                <select id="filter-items">
                  <option value="all">Semua</option>
                  <option value="active">Aktif</option>
                  <option value="done">Selesai</option>
                </select>
              </div>
            </div>
            <ul class="item-list" id="crud-list"></ul>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-alt" id="panduan">
      <div class="container">
        <div class="section-head">
          <span class="section-kicker">Panduan</span>
          <h2>Cara memakai dashboard</h2>
        </div>
        <div class="steps">
          <article class="step"><div class="step-number">1</div><h3>Tambah data</h3><p>Isi judul dan kategori pada formulir lalu simpan.</p></article>
          <article class="step"><div class="step-number">2</div><h3>Kelola status</h3><p>Gunakan tombol Selesai/Aktifkan untuk memperbarui status data.</p></article>
          <article class="step"><div class="step-number">3</div><h3>Cari &amp; hapus</h3><p>Gunakan pencarian, filter, dan tombol hapus dengan konfirmasi.</p></article>
        </div>
      </div>
    </section>`;
  return buildPageShell({
    title: `${appName} - Dashboard CRUD`,
    description: `${appName}: dashboard sederhana untuk menambah, mencari, mengubah status, dan menghapus data.`,
    brandName: appName,
    navHtml: '<a href="#beranda">Beranda</a><a href="#kelola">Kelola Data</a><a class="nav-cta" href="#panduan">Panduan</a>',
    bodyHtml: body,
    year: yearTarget,
    slug,
  }).replace(/style="[^"]*"/g, (match) => {
    if (match.includes('1.2rem')) return 'class="subheading"';
    if (match.includes('margin:0')) return 'class="field-compact"';
    return match;
  });
}

function buildDashboardAppJs() {
  return `(function () {
  'use strict';

  var STORAGE_KEY = 'dashboard-items-v1';
  var yearNode = document.getElementById('year');
  if (yearNode) yearNode.textContent = String(new Date().getFullYear());

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'item-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function loadItems() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (item) {
        return item && typeof item.title === 'string' && (item.status === 'active' || item.status === 'done');
      }).map(function (item) {
        return {
          id: String(item.id || makeId()),
          title: item.title,
          category: String(item.category || ''),
          status: item.status,
          createdAt: String(item.createdAt || ''),
          updatedAt: String(item.updatedAt || '')
        };
      });
    } catch (error) {
      return [];
    }
  }

  var items = loadItems();
  var form = document.getElementById('crud-form');
  var list = document.getElementById('crud-list');
  var statusNode = document.getElementById('crud-status');
  var searchInput = document.getElementById('search-items');
  var filterSelect = document.getElementById('filter-items');
  var totalEl = document.getElementById('total-items');
  var activeEl = document.getElementById('active-items');
  var doneEl = document.getElementById('done-items');

  function persist() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      return true;
    } catch (error) {
      return false;
    }
  }

  function setStatus(message, type) {
    if (!statusNode) return;
    statusNode.textContent = message || '';
    statusNode.className = 'form-status' + (type ? ' ' + type : '');
  }

  function render() {
    if (totalEl) totalEl.textContent = String(items.length);
    if (activeEl) activeEl.textContent = String(items.filter(function (item) { return item.status === 'active'; }).length);
    if (doneEl) doneEl.textContent = String(items.filter(function (item) { return item.status === 'done'; }).length);
    if (!list) return;

    var keyword = searchInput ? searchInput.value.trim().toLowerCase() : '';
    var filter = filterSelect ? filterSelect.value : 'all';
    var visible = items.filter(function (item) {
      if (filter !== 'all' && item.status !== filter) return false;
      if (!keyword) return true;
      return (item.title + ' ' + item.category).toLowerCase().includes(keyword);
    }).slice().sort(function (a, b) {
      return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
    });

    list.replaceChildren();
    if (!visible.length) {
      var empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = items.length ? 'Tidak ada data yang sesuai pencarian/filter.' : 'Belum ada data. Tambahkan data pertama melalui formulir.';
      list.appendChild(empty);
      return;
    }

    visible.forEach(function (item) {
      var isDone = item.status === 'done';
      var row = document.createElement('li');
      row.className = 'item-row' + (isDone ? ' done' : '');

      var main = document.createElement('div');
      main.className = 'item-main';
      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = item.title;
      var meta = document.createElement('div');
      meta.className = 'item-meta';
      meta.textContent = (item.category ? item.category + ' - ' : '') + (isDone ? 'Selesai' : 'Aktif');
      main.appendChild(title);
      main.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'item-actions';
      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'btn btn-ghost btn-sm';
      toggle.setAttribute('data-toggle-id', item.id);
      toggle.textContent = isDone ? 'Aktifkan' : 'Selesai';
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-danger btn-sm';
      remove.setAttribute('data-delete-id', item.id);
      remove.textContent = 'Hapus';
      actions.appendChild(toggle);
      actions.appendChild(remove);

      row.appendChild(main);
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var title = form.elements.title.value.trim();
      var category = form.elements.category.value.trim();
      if (title.length < 2) { setStatus('Judul/nama data minimal 2 karakter.', 'error'); form.elements.title.focus(); return; }
      var previous = items.slice();
      var now = new Date().toISOString();
      items.push({ id: makeId(), title: title, category: category, status: 'active', createdAt: now, updatedAt: now });
      if (!persist()) {
        items = previous;
        setStatus('Data gagal disimpan karena penyimpanan browser tidak tersedia.', 'error');
        return;
      }
      form.reset();
      render();
      setStatus('Data berhasil ditambahkan.', 'success');
    });
  }

  if (list) {
    list.addEventListener('click', function (event) {
      var toggleButton = event.target.closest('[data-toggle-id]');
      var deleteButton = event.target.closest('[data-delete-id]');
      var previous = items.slice();
      if (toggleButton) {
        var toggleId = toggleButton.getAttribute('data-toggle-id');
        items = items.map(function (item) {
          if (item.id !== toggleId) return item;
          return Object.assign({}, item, { status: item.status === 'done' ? 'active' : 'done', updatedAt: new Date().toISOString() });
        });
        if (!persist()) { items = previous; setStatus('Status gagal disimpan.', 'error'); return; }
        render();
        setStatus('Status data diperbarui.', 'info');
        return;
      }
      if (deleteButton) {
        var deleteId = deleteButton.getAttribute('data-delete-id');
        if (!window.confirm('Hapus data ini dari browser?')) return;
        items = items.filter(function (item) { return item.id !== deleteId; });
        if (!persist()) { items = previous; setStatus('Data gagal dihapus karena penyimpanan tidak tersedia.', 'error'); return; }
        render();
        setStatus('Data berhasil dihapus.', 'info');
      }
    });
  }

  if (searchInput) searchInput.addEventListener('input', render);
  if (filterSelect) filterSelect.addEventListener('change', render);
  render();
})();
`;
}

function buildDashboardCrudFiles({ project, client, backendSource }) {
  const appName = String(project.name || client.business_name || 'Dashboard Data').trim();
  const description = String(project.description || '').trim() || `Dashboard CRUD sederhana untuk ${appName}.`;
  const extraTable = `CREATE TABLE IF NOT EXISTS dashboard_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(150) NOT NULL,
  category VARCHAR(80) NULL,
  status ENUM('active', 'done') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dashboard_items_status (status),
  KEY idx_dashboard_items_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
  return {
    'package.json': buildVariantPackage({ project, description }),
    'README.md': buildVariantReadme({
      project,
      client,
      appName,
      description,
      features: [
        'Dashboard ringkasan total, aktif, dan selesai',
        'Tambah data dengan judul dan kategori',
        'Ubah status selesai/aktif',
        'Pencarian dan filter status',
        'Hapus data dengan konfirmasi',
        'Penyimpanan localStorage',
      ],
      storage: 'Data dashboard disimpan di localStorage browser; backend menyediakan health check dan endpoint kontak tervalidasi.',
      tableNote: 'Tabel `dashboard_items` di database/schema.sql disiapkan untuk migrasi ke MySQL.',
    }),
    'public/index.html': buildDashboardHtml({ appName, description, yearTarget: new Date().getFullYear(), slug: project.slug }),
    'public/styles.css': buildVariantStyles(),
    'public/app.js': buildDashboardAppJs(),
    'backend/server.js': backendSource,
    'database/schema.sql': buildVariantSchema({
      project,
      headerNote: 'Dashboard CRUD data/tugas',
      note: 'backend bawaan menyediakan health check & kontak; data dashboard frontend memakai localStorage.',
      extraTableSql: extraTable,
    }),
    'tests/project.test.js': buildVariantTest({
      appName,
      title: 'aset dashboard CRUD tersedia dan elemen pengelolaan lengkap',
      htmlMarkers: ['id="crud-form"', 'id="crud-list"', 'id="search-items"', 'id="filter-items"', 'id="total-items"'],
      scriptMarkers: ['localStorage', 'crud-form', 'data-toggle-id', 'data-delete-id', 'search-items'],
    }),
  };
}

export function buildVariantFiles({ appType, project, client = {}, backendSource }) {
  switch (appType) {
    case 'catalog_order':
      return buildCatalogOrderFiles({ project, client, backendSource });
    case 'booking':
      return buildBookingFiles({ project, client, backendSource });
    case 'portfolio_blog':
      return buildPortfolioBlogFiles({ project, client, backendSource });
    case 'dashboard_crud':
      return buildDashboardCrudFiles({ project, client, backendSource });
    default:
      return null;
  }
}
