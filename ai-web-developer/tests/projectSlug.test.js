import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { conciseSlug, slugify } from '../src/utils/helpers.js';

describe('Slug folder proyek ringkas & deskriptif', () => {
  test('1. Kalimat permintaan client dipersingkat menjadi kata kunci penting', () => {
    assert.equal(
      conciseSlug('Buat sebuah web pesanan yang fitur nya ada waktu klien pesan klien akan pesan lewat web tersebut'),
      'web-pesanan-waktu-klien-pesan',
    );
    assert.equal(
      conciseSlug('tolong buat web yang bisa menghitung uang harian seperti tabung. lalu harus ada hitung pengurangan uang'),
      'web-menghitung-uang-harian-tabung',
    );
  });

  test('2. Sapaan, kata perintah, dan duplikat tidak ikut masuk slug', () => {
    assert.equal(conciseSlug('Hai kak, saya mau bikin website portofolio fotografer'), 'web-portofolio-fotografer');
    assert.equal(conciseSlug('Website company profile untuk toko roti saya'), 'web-company-profile-toko-roti');
    assert.equal(conciseSlug('Tolong buatkan aplikasi kasir untuk warung saya'), 'aplikasi-kasir-warung');
    assert.equal(conciseSlug('website website web'), 'web');
  });

  test('3. Batas panjang, jumlah kata, dan fallback tetap aman', () => {
    const slug = conciseSlug('buatkan website pencatatan stok barang dan laporan penjualan untuk toko bangunan');
    assert.ok(slug.length <= 40, `Slug terlalu panjang: ${slug} (${slug.length})`);
    assert.ok(slug.split('-').length <= 5, `Slug terlalu banyak kata: ${slug}`);
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(conciseSlug('yang dan di'), 'project');
    assert.equal(conciseSlug('yang dan di', { fallback: 'proyek' }), 'proyek');
  });

  test('4. slugify lama tetap berfungsi untuk kebutuhan lain (backup/label)', () => {
    assert.equal(slugify('Backup Database 2026-12-23'), 'backup-database-2026-12-23');
    assert.equal(slugify('   ', 'fallback'), 'fallback');
  });
});
