import { buildBackendServer } from './localProjectBuilder.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });
}

export { detectLocalAppType } from './localProjectPlanner.js';

function buildSavingsStyles() {
  return `:root {
  --ink: #0f172a;
  --text: #334155;
  --muted: #64748b;
  --line: #e2e8f0;
  --bg: #f1f5f9;
  --card: #ffffff;
  --primary: #0f766e;
  --primary-dark: #115e59;
  --primary-soft: #ccfbf1;
  --danger: #b91c1c;
  --danger-soft: #fee2e2;
  --radius: 18px;
  --shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 18px 40px -24px rgba(15, 23, 42, 0.28);
  --font: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
}

* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: var(--font);
  color: var(--text);
  background: radial-gradient(circle at 12% 0%, #ccfbf1 0%, transparent 38%), radial-gradient(circle at 90% 8%, #dbeafe 0%, transparent 34%), var(--bg);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; text-decoration: none; }
button, input, select { font: inherit; }
.container { width: min(1100px, calc(100% - 36px)); margin: 0 auto; }

.site-header {
  position: sticky; top: 0; z-index: 40;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--line);
}
.header-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 68px; }
.brand { display: inline-flex; align-items: center; gap: 11px; font-weight: 800; color: var(--ink); letter-spacing: -0.02em; }
.brand-mark {
  width: 40px; height: 40px; display: inline-grid; place-items: center; border-radius: 12px;
  color: #fff; font-weight: 800; background: linear-gradient(135deg, var(--primary), #0ea5e9);
  box-shadow: 0 10px 20px -10px rgba(15, 118, 110, 0.9);
}
.brand-name { font-size: 1.02rem; }
.nav { display: flex; gap: 22px; font-weight: 600; color: var(--text); font-size: 0.94rem; }
.nav a:hover { color: var(--primary); }

main { padding: 42px 0 64px; }
.hero { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.75fr); gap: 26px; align-items: stretch; margin-bottom: 26px; }
.hero-copy { padding: 8px 0; }
.eyebrow { display: inline-flex; align-items: center; gap: 8px; padding: 6px 13px; border-radius: 999px; background: #ffffff; border: 1px solid #99f6e4; color: var(--primary-dark); font-weight: 700; font-size: 0.8rem; margin-bottom: 14px; }
.eyebrow-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--primary); }
.hero h1 { margin: 0 0 12px; font-size: clamp(1.9rem, 4vw, 2.85rem); line-height: 1.1; letter-spacing: -0.035em; color: var(--ink); font-weight: 800; }
.hero h1 span { display: block; margin-top: 6px; font-size: 0.6em; letter-spacing: -0.02em; font-weight: 700; color: var(--primary); }
.hero p { margin: 0; color: var(--muted); max-width: 620px; font-size: 1rem; }

.balance-card {
  display: flex; flex-direction: column; justify-content: space-between; gap: 14px;
  padding: 24px; border-radius: 22px; color: #e2e8f0;
  background: linear-gradient(155deg, #0f172a 0%, #115e59 100%);
  box-shadow: 0 28px 50px -26px rgba(15, 23, 42, 0.65);
}
.balance-card-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 0.82rem; color: #99f6e4; font-weight: 700; }
.balance-card .balance-label { color: #cbd5e1; font-size: 0.86rem; }
.balance-total { font-size: clamp(1.8rem, 4vw, 2.5rem); font-weight: 800; letter-spacing: -0.03em; color: #ffffff; line-height: 1.15; word-break: break-word; }
.balance-note { margin: 0; color: #94a3b8; font-size: 0.8rem; }

.stats-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 28px; }
.stat-card { padding: 17px 18px; background: var(--card); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
.stat-label { font-size: 0.78rem; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
.stat-value { margin-top: 4px; font-size: 1.32rem; font-weight: 800; color: var(--ink); letter-spacing: -0.02em; word-break: break-word; }
.stat-value.in { color: #15803d; }
.stat-value.out { color: var(--danger); }

.panel { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); margin-bottom: 26px; overflow: hidden; }
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 18px 22px; border-bottom: 1px solid var(--line); }
.panel-head h2 { margin: 0; font-size: 1.06rem; color: var(--ink); }
.panel-head p { margin: 2px 0 0; font-size: 0.86rem; color: var(--muted); }
.panel-body { padding: 20px 22px 24px; }

.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.field { display: grid; gap: 6px; }
.field.full { grid-column: 1 / -1; }
.field label { font-size: 0.83rem; font-weight: 700; color: #334155; }
.field .hint { font-weight: 400; color: var(--muted); font-size: 0.78rem; }
input[type="number"], input[type="date"], input[type="text"], select {
  width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 11px; background: #fff; color: var(--ink);
}
input:focus, select:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15); }
.rp-input { display: flex; align-items: center; border: 1px solid #cbd5e1; border-radius: 11px; overflow: hidden; background: #fff; }
.rp-input span { padding: 10px 0 10px 12px; color: var(--muted); font-weight: 700; font-size: 0.9rem; }
.rp-input input { border: 0; border-radius: 0; padding-left: 8px; }
.rp-input:focus-within { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15); }

.type-toggle { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.type-option { position: relative; }
.type-option input { position: absolute; opacity: 0; inset: 0; cursor: pointer; }
.type-option span {
  display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px 12px; border-radius: 11px;
  border: 1px solid #cbd5e1; background: #fff; font-weight: 700; font-size: 0.9rem; color: var(--text); cursor: pointer;
}
.type-option input:checked + span.in { border-color: #86efac; background: #f0fdf4; color: #15803d; }
.type-option input:checked + span.out { border-color: #fecaca; background: #fef2f2; color: var(--danger); }
.type-option input:focus-visible + span { outline: 2px solid var(--primary); outline-offset: 2px; }

.form-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 18px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  padding: 11px 20px; border-radius: 12px; border: 1px solid transparent; font-weight: 700; cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
.btn:active { transform: translateY(1px); }
.btn-primary { color: #fff; background: linear-gradient(135deg, var(--primary), #0ea5e9); box-shadow: 0 14px 26px -14px rgba(15, 118, 110, 0.9); }
.btn-primary:hover { box-shadow: 0 18px 30px -14px rgba(15, 118, 110, 0.95); }
.btn-ghost { background: #fff; color: var(--ink); border-color: var(--line); }
.btn-ghost:hover { border-color: #99f6e4; color: var(--primary-dark); }
.btn-danger { background: #fef2f2; color: var(--danger); border-color: #fecaca; }
.btn-sm { padding: 6px 11px; font-size: 0.8rem; border-radius: 9px; }
.feedback { margin: 0; min-height: 22px; font-size: 0.88rem; font-weight: 600; }
.feedback.ok { color: #15803d; }
.feedback.error { color: var(--danger); }
.feedback.info { color: var(--muted); }

.history-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.history-tools select { width: auto; min-width: 150px; padding: 8px 10px; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { padding: 11px 14px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 800; background: #f8fafc; white-space: nowrap; }
tbody tr:last-child td { border-bottom: 0; }
tbody tr:hover { background: #f8fafc; }
td.nowrap { white-space: nowrap; }
.tx-note { font-weight: 700; color: var(--ink); }
.tx-sub { color: var(--muted); font-size: 0.78rem; margin-top: 2px; }
.tx-amount { font-weight: 800; font-family: var(--mono); font-size: 0.86rem; white-space: nowrap; }
.tx-amount.in { color: #15803d; }
.tx-amount.out { color: var(--danger); }
.badge { display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px; font-size: 0.74rem; font-weight: 800; white-space: nowrap; }
.badge.in { background: #dcfce7; color: #166534; }
.badge.out { background: #fee2e2; color: #991b1b; }
.empty { padding: 34px 20px; text-align: center; color: var(--muted); }
.empty strong { display: block; color: var(--ink); margin-bottom: 4px; }
.summary-strip { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 12px 22px; background: #f8fafc; border-top: 1px solid var(--line); color: var(--muted); font-size: 0.84rem; }
.summary-strip strong { color: var(--ink); }

.site-footer { padding: 26px 0 34px; color: var(--muted); font-size: 0.84rem; }
.footer-inner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }

@media (max-width: 900px) {
  .hero { grid-template-columns: 1fr; }
  .stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .nav { gap: 14px; font-size: 0.86rem; }
  .brand-name { font-size: 0.94rem; }
  main { padding: 28px 0 48px; }
  .form-grid { grid-template-columns: 1fr; }
  .stats-grid { grid-template-columns: 1fr; }
  .panel-head, .panel-body { padding-left: 16px; padding-right: 16px; }
  .summary-strip { padding-left: 16px; padding-right: 16px; }
}
`;
}

function buildSavingsHtml({ appName, slug, yearTarget }) {
  const safeName = escapeHtml(appName);
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${safeName}: catat uang masuk dan pengeluaran harian seperti tabung, lengkap dengan tanggal, tujuan pengeluaran, dan sisa saldo.">
  <meta name="theme-color" content="#0f766e">
  <title>${safeName} - Catat Tabungan &amp; Pengeluaran Harian</title>
  <link rel="stylesheet" href="./styles.css">
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#ringkasan" aria-label="${safeName} - beranda">
        <span class="brand-mark" aria-hidden="true">Rp</span>
        <span class="brand-name">${safeName}</span>
      </a>
      <nav class="nav" aria-label="Navigasi utama">
        <a href="#ringkasan">Ringkasan</a>
        <a href="#catat">Catat</a>
        <a href="#riwayat">Riwayat</a>
      </nav>
    </div>
  </header>

  <main id="ringkasan">
    <div class="container">
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow"><span class="eyebrow-dot" aria-hidden="true"></span>Pencatat Keuangan Harian</span>
          <h1>Hitung uang harian seperti tabung<span>Kurangi pengeluaran, lihat tanggal &amp; tujuannya.</span></h1>
          <p>Catat setiap uang yang masuk ke tabungan dan setiap uang yang dipakai. Saldo dihitung otomatis, riwayat tersimpan rapi di perangkat ini, dan bisa dilihat kapan saja.</p>
        </div>
        <div class="balance-card">
          <div class="balance-card-top"><span>Saldo Tabungan</span><span>● Aktif</span></div>
          <div>
            <div class="balance-label">Sisa uang di tabungan saat ini</div>
            <div class="balance-total" id="saldo-total" aria-live="polite">Rp 0</div>
          </div>
          <p class="balance-note">Saldo = total uang masuk − total pengeluaran.</p>
        </div>
      </section>

      <section class="stats-grid" aria-label="Ringkasan keuangan">
        <article class="stat-card">
          <div class="stat-label">Total Uang Masuk</div>
          <div class="stat-value in" id="total-masuk">Rp 0</div>
        </article>
        <article class="stat-card">
          <div class="stat-label">Total Pengeluaran</div>
          <div class="stat-value out" id="total-keluar">Rp 0</div>
        </article>
        <article class="stat-card">
          <div class="stat-label">Pengeluaran Hari Ini</div>
          <div class="stat-value" id="keluar-hari-ini">Rp 0</div>
        </article>
      </section>

      <section class="panel" id="catat">
        <div class="panel-head">
          <div>
            <h2>Catat Transaksi</h2>
            <p>Masukkan uang ke tabungan atau catat pengurangan uang beserta tanggal dan tujuan pemakaiannya.</p>
          </div>
        </div>
        <div class="panel-body">
          <form id="transaction-form" novalidate>
            <div class="form-grid">
              <div class="field full">
                <label>Jenis transaksi</label>
                <div class="type-toggle" role="radiogroup" aria-label="Jenis transaksi">
                  <label class="type-option">
                    <input type="radio" name="type" value="in" checked>
                    <span class="in">↓ Uang Masuk (Tabung)</span>
                  </label>
                  <label class="type-option">
                    <input type="radio" name="type" value="out">
                    <span class="out">↑ Uang Keluar (Pengurangan)</span>
                  </label>
                </div>
              </div>
              <div class="field">
                <label for="amount">Nominal <span class="hint">(angka rupiah)</span></label>
                <div class="rp-input">
                  <span>Rp</span>
                  <input id="amount" name="amount" type="number" inputmode="numeric" min="1" step="1" placeholder="Contoh: 50000" required>
                </div>
              </div>
              <div class="field">
                <label for="date">Tanggal <span class="hint">(kapan)</span></label>
                <input id="date" name="date" type="date" required>
              </div>
              <div class="field full">
                <label for="note">Keterangan / tujuan uang dipakai <span class="hint">(untuk apa)</span></label>
                <input id="note" name="note" type="text" maxlength="120" placeholder="Contoh: tabungan pagi / beli makan siang / bayar bensin" required autocomplete="off">
              </div>
            </div>
            <div class="form-actions">
              <button class="btn btn-primary" id="submit-button" type="submit">Simpan Transaksi</button>
              <p class="feedback info" id="form-feedback" role="status" aria-live="polite"></p>
            </div>
          </form>
        </div>
      </section>

      <section class="panel" id="riwayat">
        <div class="panel-head">
          <div>
            <h2>Riwayat Transaksi</h2>
            <p>Semua uang masuk dan pengeluaran tercatat lengkap dengan tanggal, tujuan, dan sisa saldo.</p>
          </div>
          <div class="history-tools">
            <label for="filter-type" class="hint">Tampilkan</label>
            <select id="filter-type" aria-label="Filter jenis transaksi">
              <option value="all">Semua transaksi</option>
              <option value="in">Uang masuk</option>
              <option value="out">Pengeluaran</option>
            </select>
            <button class="btn btn-danger btn-sm" id="reset-data" type="button">Reset Data</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Jenis</th>
                <th>Keterangan / Tujuan</th>
                <th>Nominal</th>
                <th>Sisa Saldo</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody id="history-body"></tbody>
          </table>
        </div>
        <div class="summary-strip">
          <span>Total transaksi tercatat: <strong id="total-transaksi">0</strong></span>
          <span>Data disimpan otomatis di browser perangkat ini (localStorage).</span>
        </div>
      </section>
    </div>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <span>&copy; <span id="year">${yearTarget}</span> ${safeName}. Dibuat untuk pencatatan keuangan harian.</span>
      <span>Proyek: ${escapeHtml(slug)}</span>
    </div>
  </footer>

  <script src="./app.js" defer></script>
</body>
</html>
`;
}

function buildSavingsAppJs() {
  return `(function () {
  'use strict';

  var STORAGE_KEY = 'tabungan-harian-v1';
  var form = document.getElementById('transaction-form');
  var amountInput = document.getElementById('amount');
  var dateInput = document.getElementById('date');
  var noteInput = document.getElementById('note');
  var feedback = document.getElementById('form-feedback');
  var historyBody = document.getElementById('history-body');
  var filterSelect = document.getElementById('filter-type');
  var resetButton = document.getElementById('reset-data');
  var saldoEl = document.getElementById('saldo-total');
  var masukEl = document.getElementById('total-masuk');
  var keluarEl = document.getElementById('total-keluar');
  var hariIniEl = document.getElementById('keluar-hari-ini');
  var totalTxEl = document.getElementById('total-transaksi');

  function todayIso() {
    var now = new Date();
    var offset = now.getTimezoneOffset();
    return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
  }

  function formatRupiah(value) {
    var safe = Math.round(Number(value) || 0);
    try {
      return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(safe);
    } catch (error) {
      return 'Rp ' + String(safe).replace(/\\B(?=(\\d{3})+(?!\\d))/g, '.');
    }
  }

  function formatDate(isoDate) {
    if (!isoDate) return '-';
    var parts = String(isoDate).split('-');
    if (parts.length !== 3) return isoDate;
    var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(date.getTime())) return isoDate;
    try {
      return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (error) {
      return isoDate;
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'tx-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function loadTransactions() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (item) {
        return item && (item.type === 'in' || item.type === 'out') && Number(item.amount) > 0 && typeof item.date === 'string';
      }).map(function (item) {
        return {
          id: String(item.id || makeId()),
          type: item.type,
          amount: Math.round(Number(item.amount)),
          date: item.date,
          note: String(item.note || ''),
          createdAt: item.createdAt || new Date().toISOString(),
        };
      });
    } catch (error) {
      return [];
    }
  }

  var transactions = loadTransactions();

  function persist() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
    } catch (error) {
      showFeedback('Data gagal disimpan di browser (penyimpanan lokal tidak tersedia).', 'error');
    }
  }

  function sortChronologically(list) {
    return list.slice().sort(function (a, b) {
      if (a.date === b.date) return String(a.createdAt).localeCompare(String(b.createdAt));
      return a.date < b.date ? -1 : 1;
    });
  }

  // Hitung sisa saldo setelah tiap transaksi (urut dari transaksi paling lama).
  function balancesById() {
    var map = {};
    var running = 0;
    sortChronologically(transactions).forEach(function (tx) {
      running += tx.type === 'in' ? tx.amount : -tx.amount;
      map[tx.id] = running;
    });
    return map;
  }

  function computeTotals() {
    var masuk = 0;
    var keluar = 0;
    var keluarHariIni = 0;
    var today = todayIso();
    transactions.forEach(function (tx) {
      if (tx.type === 'in') masuk += tx.amount;
      else {
        keluar += tx.amount;
        if (tx.date === today) keluarHariIni += tx.amount;
      }
    });
    return { masuk: masuk, keluar: keluar, saldo: masuk - keluar, keluarHariIni: keluarHariIni };
  }

  function showFeedback(message, tone) {
    if (!feedback) return;
    feedback.textContent = message || '';
    feedback.className = 'feedback ' + (tone || 'info');
  }

  function render() {
    var totals = computeTotals();
    if (saldoEl) saldoEl.textContent = formatRupiah(totals.saldo);
    if (masukEl) masukEl.textContent = formatRupiah(totals.masuk);
    if (keluarEl) keluarEl.textContent = formatRupiah(totals.keluar);
    if (hariIniEl) hariIniEl.textContent = formatRupiah(totals.keluarHariIni);
    if (totalTxEl) totalTxEl.textContent = String(transactions.length);

    var filter = filterSelect ? filterSelect.value : 'all';
    var balances = balancesById();
    var rows = transactions
      .filter(function (tx) { return filter === 'all' || tx.type === filter; })
      .slice()
      .sort(function (a, b) {
        if (a.date === b.date) return String(b.createdAt).localeCompare(String(a.createdAt));
        return a.date < b.date ? 1 : -1;
      });

    if (!historyBody) return;
    historyBody.replaceChildren();
    if (!rows.length) {
      var emptyRow = document.createElement('tr');
      var emptyCell = document.createElement('td');
      emptyCell.colSpan = 6;
      var emptyBox = document.createElement('div');
      emptyBox.className = 'empty';
      var emptyTitle = document.createElement('strong');
      emptyTitle.textContent = 'Belum ada transaksi';
      emptyBox.appendChild(emptyTitle);
      emptyBox.appendChild(document.createTextNode(
        transactions.length ? 'Tidak ada transaksi untuk filter yang dipilih.' : 'Mulai catat uang masuk atau pengeluaran pertama Anda pada formulir di atas.'
      ));
      emptyCell.appendChild(emptyBox);
      emptyRow.appendChild(emptyCell);
      historyBody.appendChild(emptyRow);
      return;
    }

    var fragment = document.createDocumentFragment();
    rows.forEach(function (tx) {
      var isIn = tx.type === 'in';
      var sign = isIn ? '+' : '-';
      var balance = typeof balances[tx.id] === 'number' ? balances[tx.id] : 0;
      var row = document.createElement('tr');

      var dateCell = document.createElement('td');
      dateCell.className = 'nowrap';
      dateCell.appendChild(document.createTextNode(formatDate(tx.date)));
      var dateSub = document.createElement('div');
      dateSub.className = 'tx-sub';
      dateSub.textContent = tx.date;
      dateCell.appendChild(dateSub);
      row.appendChild(dateCell);

      var badgeCell = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = isIn ? 'badge in' : 'badge out';
      badge.textContent = isIn ? 'Uang Masuk' : 'Pengeluaran';
      badgeCell.appendChild(badge);
      row.appendChild(badgeCell);

      var noteCell = document.createElement('td');
      var noteBox = document.createElement('div');
      noteBox.className = 'tx-note';
      noteBox.textContent = tx.note || '-';
      noteCell.appendChild(noteBox);
      row.appendChild(noteCell);

      var amountCell = document.createElement('td');
      amountCell.className = 'tx-amount ' + (isIn ? 'in' : 'out');
      amountCell.textContent = sign + ' ' + formatRupiah(tx.amount);
      row.appendChild(amountCell);

      var balanceCell = document.createElement('td');
      balanceCell.className = 'tx-amount';
      balanceCell.textContent = formatRupiah(balance);
      row.appendChild(balanceCell);

      var actionCell = document.createElement('td');
      var deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'btn btn-danger btn-sm';
      deleteButton.setAttribute('data-delete-id', tx.id);
      deleteButton.textContent = 'Hapus';
      actionCell.appendChild(deleteButton);
      row.appendChild(actionCell);

      fragment.appendChild(row);
    });
    historyBody.appendChild(fragment);
  }

  if (dateInput && !dateInput.value) dateInput.value = todayIso();

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var checked = form.querySelector('input[name="type"]:checked');
      var type = checked ? checked.value : 'in';
      var amount = Math.round(Number(amountInput ? amountInput.value : 0));
      var date = dateInput ? dateInput.value : '';
      var note = noteInput ? noteInput.value.trim() : '';

      if (!Number.isFinite(amount) || amount <= 0) {
        showFeedback('Nominal wajib diisi dengan angka lebih dari 0.', 'error');
        if (amountInput) amountInput.focus();
        return;
      }
      if (!date) {
        showFeedback('Tanggal transaksi wajib diisi.', 'error');
        if (dateInput) dateInput.focus();
        return;
      }
      if (note.length < 2) {
        showFeedback('Keterangan / tujuan uang dipakai wajib diisi (minimal 2 karakter).', 'error');
        if (noteInput) noteInput.focus();
        return;
      }
      if (type === 'out') {
        var totals = computeTotals();
        if (amount > totals.saldo) {
          showFeedback('Saldo tabungan tidak cukup. Saldo saat ini ' + formatRupiah(totals.saldo) + ', pengeluaran ' + formatRupiah(amount) + '.', 'error');
          if (amountInput) amountInput.focus();
          return;
        }
      }

      var tx = {
        id: makeId(),
        type: type,
        amount: amount,
        date: date,
        note: note,
        createdAt: new Date().toISOString()
      };
      transactions.push(tx);
      persist();
      render();
      showFeedback(
        (type === 'in' ? 'Uang masuk ' : 'Pengeluaran ') + formatRupiah(amount) + ' berhasil dicatat' +
          (type === 'out' ? ' untuk ' + note + '.' : ' ke tabungan.'),
        'ok'
      );
      if (amountInput) amountInput.value = '';
      if (noteInput) noteInput.value = '';
      if (amountInput) amountInput.focus();
    });
  }

  if (filterSelect) filterSelect.addEventListener('change', render);

  if (historyBody) {
    historyBody.addEventListener('click', function (event) {
      var button = event.target.closest('[data-delete-id]');
      if (!button) return;
      var id = button.getAttribute('data-delete-id');
      var target = transactions.find(function (tx) { return tx.id === id; });
      if (!target) return;
      if (!window.confirm('Hapus transaksi "' + (target.note || '-') + '" sebesar ' + formatRupiah(target.amount) + '?')) return;
      transactions = transactions.filter(function (tx) { return tx.id !== id; });
      persist();
      render();
      showFeedback('Transaksi berhasil dihapus.', 'info');
    });
  }

  if (resetButton) {
    resetButton.addEventListener('click', function () {
      if (!transactions.length) {
        showFeedback('Belum ada data untuk direset.', 'info');
        return;
      }
      if (!window.confirm('Hapus semua transaksi tabungan yang tersimpan di browser ini?')) return;
      transactions = [];
      persist();
      render();
      showFeedback('Semua data transaksi sudah direset.', 'info');
    });
  }

  render();
})();
`;
}

function buildSavingsSchema(project) {
  const dbName = project.slug.replace(/-/g, '_');
  const now = new Date().toISOString().slice(0, 10);
  return `-- Schema database aplikasi tabungan harian: ${project.name}
-- Dibuat: ${now}

CREATE DATABASE IF NOT EXISTS \`${dbName}\`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE \`${dbName}\`;

-- Catatan: aplikasi bawaan menyimpan transaksi di localStorage browser (public/app.js).
-- Tabel di bawah siap dipakai jika data ingin dipindah/disinkronkan ke MySQL.
CREATE TABLE IF NOT EXISTS savings_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  type ENUM('in', 'out') NOT NULL,
  amount DECIMAL(14, 2) NOT NULL,
  transaction_date DATE NOT NULL,
  note VARCHAR(200) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_savings_type (type),
  KEY idx_savings_date (transaction_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
}

function buildSavingsTest({ appName }) {
  const nameLiteral = JSON.stringify(appName);
  return `import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer, projectRoot } from '../backend/server.js';

test('aset frontend aplikasi tabungan harian tersedia', async () => {
  const html = await fs.readFile(path.join(projectRoot, 'public', 'index.html'), 'utf8');
  const css = await fs.readFile(path.join(projectRoot, 'public', 'styles.css'), 'utf8');
  const script = await fs.readFile(path.join(projectRoot, 'public', 'app.js'), 'utf8');

  assert.match(html, /<title>/);
  assert.ok(html.includes(${nameLiteral}));
  assert.ok(html.includes('./styles.css'));
  assert.ok(html.includes('./app.js'));
  assert.match(html, /id="transaction-form"/);
  assert.match(html, /id="saldo-total"/);
  assert.match(html, /id="total-masuk"/);
  assert.match(html, /id="total-keluar"/);
  assert.match(html, /id="history-body"/);
  assert.match(html, /name="date"/);
  assert.match(html, /name="note"/);
  assert.match(css, /@media/);
  assert.ok(script.includes('localStorage'));
  assert.ok(script.includes("tx.type === 'in' ? tx.amount : -tx.amount"), 'Saldo dihitung dari uang masuk dikurangi pengeluaran');
  assert.ok(script.includes("type === 'out'"), 'Pengeluaran mengurangi saldo tabungan');
});

test('backend menyajikan halaman aplikasi tabungan dan health check', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const health = await fetch(baseUrl + '/api/health');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');

  const home = await fetch(baseUrl + '/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.ok(html.includes(${nameLiteral}));
  assert.match(html, /id="transaction-form"/);

  const script = await fetch(baseUrl + '/app.js');
  assert.equal(script.status, 200);
  assert.match(await script.text(), /localStorage/);

  const missing = await fetch(baseUrl + '/halaman-tidak-ada');
  assert.equal(missing.status, 404);
});
`;
}

function buildSavingsReadme({ project, client, appName }) {
  return `# ${appName}

Aplikasi pencatat tabungan dan pengeluaran uang harian untuk ${client.business_name || client.name || 'client'}.

- Client: ${client.name || client.business_name || client.wa_phone || '-'}
- Slug proyek: ${project.slug}

## Fitur

- Menghitung saldo tabungan otomatis dari total uang masuk dikurangi total pengeluaran.
- Form catat transaksi: jenis (uang masuk / uang keluar), nominal rupiah, tanggal (kapan), dan keterangan/tujuan (untuk apa uang dipakai).
- Pengeluaran ditolak jika nominalnya melebihi saldo tabungan saat ini.
- Ringkasan total uang masuk, total pengeluaran, pengeluaran hari ini, dan sisa saldo.
- Riwayat transaksi lengkap dengan tanggal, tujuan, nominal, dan sisa saldo setelah transaksi; bisa difilter dan dihapus.
- Data tersimpan di localStorage browser sehingga tetap ada setelah halaman ditutup/dibuka lagi.

## Menjalankan website

    npm start

Lalu buka http://localhost:3000

## Menjalankan test

    npm test

## Struktur

- public/index.html - halaman utama aplikasi tabungan harian
- public/styles.css - tampilan responsif
- public/app.js - logika pemasukan, pengurangan/pengeluaran, saldo, riwayat, dan localStorage
- backend/server.js - server HTTP Node.js (GET /api/health, penyajian file statis, endpoint kontak)
- database/schema.sql - schema database MySQL (siap pakai jika ingin pindah dari localStorage)
- tests/project.test.js - pengujian frontend dan backend

## Deployment

Lihat deploy/DEPLOYMENT.md untuk langkah deployment. Deployment production memerlukan persetujuan admin.
`;
}

export function buildSavingsTrackerFiles({ project, client = {} }) {
  const appName = 'Tabungan Harian';
  const description = `Aplikasi ${appName}: hitung uang harian seperti tabung, catat pengurangan/pengeluaran lengkap dengan tanggal dan tujuan pemakaian.`;
  const html = buildSavingsHtml({ appName, slug: project.slug, yearTarget: new Date().getFullYear() });

  return {
    'package.json': `${JSON.stringify(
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
    )}\n`,
    'README.md': buildSavingsReadme({ project, client, appName }),
    'public/index.html': html,
    'public/styles.css': buildSavingsStyles(),
    'public/app.js': buildSavingsAppJs(),
    'backend/server.js': buildBackendServer({ businessName: appName }),
    'database/schema.sql': buildSavingsSchema(project),
    'tests/project.test.js': buildSavingsTest({ appName }),
  };
}
