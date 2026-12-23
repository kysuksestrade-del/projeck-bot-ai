import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildTemplateFiles } from '../src/agents/localProjectBuilder.js';
import { detectLocalAppType } from '../src/agents/localSavingsBuilder.js';

const savingsProject = {
  name: 'Web yang bisa menghitung uang harian seperti tabung. lalu hrus ada hitung pen...',
  slug: 'web-menghitung-uang-harian-tabung',
  description:
    'tolong buat web yang bisa menghitung uang harian seperti tabung. lalu hrus ada hitung pengurangan uang dan detailnya termasuk seperti kpn dan untuk apa duit nya di pakai',
  requirements:
    'tolong buat web yang bisa menghitung uang harian seperti tabung. lalu hrus ada hitung pengurangan uang dan detailnya termasuk seperti kpn dan untuk apa duit nya di pakai',
};

describe('Generator lokal: aplikasi tabungan / penghitung uang harian', () => {
  test('1. Permintaan tabungan/uang harian terdeteksi sebagai savings_tracker, company profile tetap company_profile', () => {
    assert.equal(detectLocalAppType(savingsProject), 'savings_tracker');
    assert.equal(
      detectLocalAppType({
        name: 'Website company profile untuk toko kue',
        description: 'Website company profile untuk toko kue saya.',
        requirements: '',
      }),
      'company_profile',
    );
  });

  test('2. Aplikasi tabungan dibuat fungsional: form pemasukan/pengeluaran, tanggal, tujuan, saldo & riwayat', () => {
    const files = buildTemplateFiles({ project: savingsProject, client: { name: 'Asya', business_name: 'Asya' } });
    const html = files['public/index.html'];
    const js = files['public/app.js'];
    const css = files['public/styles.css'];

    for (const rel of [
      'package.json',
      'README.md',
      'public/index.html',
      'public/styles.css',
      'public/app.js',
      'backend/server.js',
      'database/schema.sql',
      'tests/project.test.js',
    ]) {
      assert.ok(files[rel], `File ${rel} harus tersedia`);
    }

    assert.match(html, /id="transaction-form"/);
    assert.match(html, /id="saldo-total"/);
    assert.match(html, /id="total-masuk"/);
    assert.match(html, /id="total-keluar"/);
    assert.match(html, /id="keluar-hari-ini"/);
    assert.match(html, /id="history-body"/);
    assert.match(html, /name="amount"/);
    assert.match(html, /name="date"/);
    assert.match(html, /name="note"/);
    assert.match(html, /value="in"/);
    assert.match(html, /value="out"/);
    assert.match(html, /Keterangan \/ tujuan uang dipakai/);

    // Bukan lagi landing page company profile generik.
    assert.doesNotMatch(html, /Solusi Digital Terpercaya/);
    assert.doesNotMatch(html, /Mulai Konsultasi/);
    assert.doesNotMatch(html, /Lihat Layanan/);

    // Logika nyata: saldo = masuk - keluar, pengeluaran mengurangi saldo & ditolak jika melebihi saldo.
    assert.match(js, /STORAGE_KEY = 'tabungan-harian-v1'/);
    assert.match(js, /localStorage/);
    assert.match(js, /tx\.type === 'in' \? tx\.amount : -tx\.amount/);
    assert.match(js, /Saldo tabungan tidak cukup/);
    assert.match(js, /keluar-hari-ini/);
    assert.match(js, /data-delete-id/);
    assert.match(js, /formatRupiah/);
    assert.match(css, /@media/);
    assert.match(files['tests/project.test.js'], /id="transaction-form"/);
  });

  test('3. Permintaan company profile tetap memakai template profil bisnis', () => {
    const files = buildTemplateFiles({
      project: {
        name: 'Website company profile untuk toko kue',
        slug: 'web-company-profile-toko-kue',
        description: 'Website company profile untuk toko kue saya.',
        requirements: 'Website company profile untuk toko kue saya.',
      },
      client: { name: 'Bu Uji', business_name: 'Toko Kue Uji' },
    });
    assert.match(files['public/index.html'], /id="contact-form"/);
    assert.match(files['public/index.html'], /Solusi Digital Terpercaya/);
    assert.doesNotMatch(files['public/index.html'], /id="transaction-form"/);
  });
});
