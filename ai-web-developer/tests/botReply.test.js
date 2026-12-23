process.env.NODE_ENV = 'test';
process.env.OPENAI_API_KEY = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.AUTO_BUILD_FROM_CHAT = 'false';
process.env.TEST_BOT_OPERATING_HOURS = '';

import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

let hoursLib;
let hoursService;
let composer;
let typing;
let prompts;

before(async () => {
  hoursLib = await import('../src/utils/operatingHours.js');
  hoursService = await import('../src/services/operatingHoursService.js');
  composer = await import('../src/agents/localReplyComposer.js');
  typing = await import('../src/utils/typingEffect.js');
  prompts = await import('../src/agents/prompts.js');
});

describe('Jam operasional bot', () => {
  const schedule = { enabled: true, start: '08:00', end: '24:00', timezone: 'Asia/Jakarta' };

  test('parsing & normalisasi jam 24 jam termasuk 24:00', () => {
    assert.equal(hoursLib.parseClockToMinutes('08:00'), 480);
    assert.equal(hoursLib.parseClockToMinutes('24:00'), 1440);
    assert.equal(hoursLib.parseClockToMinutes('24:01'), null);
    assert.equal(hoursLib.parseClockToMinutes('25:00'), null);
    assert.equal(hoursLib.parseClockToMinutes('07:60'), null);
    assert.equal(hoursLib.normalizeClock('8:00'), '08:00');
    assert.equal(hoursLib.normalizeClock('24:00', { allowEndOfDay: true }), '24:00');
    assert.equal(hoursLib.normalizeClock('24:00'), null);
    assert.equal(hoursLib.formatClockDisplay(480), '08.00');
    assert.equal(hoursLib.formatClockDisplay(1440), '24.00');
  });

  test('08.00–24.00 WIB: buka mulai 08.00, tutup tepat 00.00 tengah malam', () => {
    // Waktu UTC → WIB = UTC+7.
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T00:59:00Z'), schedule), false, '07.59 WIB tutup');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T01:00:00Z'), schedule), true, '08.00 WIB buka');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T16:59:00Z'), schedule), true, '23.59 WIB masih buka');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T17:00:00Z'), schedule), false, '00.00 WIB tutup');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T03:00:00Z'), schedule), true, '10.00 WIB buka');
  });

  test('Jadwal melewati tengah malam (22.00–06.00) dan jadwal nonaktif', () => {
    const overnight = { enabled: true, start: '22:00', end: '06:00', timezone: 'Asia/Jakarta' };
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T15:00:00Z'), overnight), true, '22.00 WIB buka');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-21T20:00:00Z'), overnight), true, '03.00 WIB buka');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T05:00:00Z'), overnight), false, '12.00 WIB tutup');
    assert.equal(hoursLib.isWithinOperatingHours(new Date('2026-12-22T05:00:00Z'), { ...overnight, enabled: false }), true);
  });

  test('status jam operasional: label, status buka/tutup, dan konfigurasi test aman', () => {
    assert.equal(hoursService.getOperatingHoursStatus().label, '24 jam WIB', 'Saat test jadwal dinonaktifkan agar deterministik');
    const closed = hoursService.getOperatingHoursStatus(new Date('2026-12-22T00:59:00Z'), {
      enabled: true,
      start: '08:00',
      end: '24:00',
    });
    assert.equal(closed.is_open, false);
    assert.equal(closed.label, '08.00–24.00 WIB');
    assert.equal(closed.current_time, '07.59');
    assert.equal(closed.status_text, 'Di luar jam operasional');
    assert.equal(closed.timezone_label, 'WIB');

    const open = hoursService.getOperatingHoursStatus(new Date('2026-12-22T01:00:00Z'), {
      enabled: true,
      start: '08:00',
      end: '24:00',
    });
    assert.equal(open.is_open, true);
    assert.equal(open.current_time, '08.00');
    assert.equal(open.status_text, 'Dalam jam operasional');
  });
});

describe('Klasifikasi & kualitas balasan lokal', () => {
  test('pertanyaan biaya pembuatan website tidak salah diklasifikasikan sebagai proyek baru', () => {
    assert.equal(
      composer.detectCategory('Saya mau tanya berapa estimasi biaya pembuatan website toko online?'),
      'question',
    );
    assert.equal(composer.detectCategory('Berapa lama pengerjaan website company profile?'), 'question');
    assert.equal(composer.detectCategory('Bisa buat website toko online?'), 'question');
    assert.equal(composer.detectCategory('Halo, saya ingin membuat website company profile untuk toko roti saya.'), 'new_project');
    assert.equal(composer.detectCategory('Halo kak, saya mau buat website katalog produk juga.'), 'new_project');
    assert.equal(composer.detectCategory('Website saya error, halaman kontak tidak bisa dibuka.'), 'bug');
    assert.equal(composer.detectCategory('Selamat pagi, apakah bisa tambah fitur katalog produk di website kami?'), 'feature');
    assert.equal(composer.detectCategory('Saya butuh maintenance rutin dan backup bulanan untuk website.'), 'maintenance');
  });

  test('jenis pertanyaan dikenali sesuai maksud spesifik', () => {
    const cases = [
      ['Berapa estimasi biaya pembuatan website toko online?', 'pricing'],
      ['Berapa lama pengerjaan website company profile?', 'timeline'],
      ['Bagaimana cara pembayaran dan apakah bisa DP?', 'payment'],
      ['Bagaimana status proyek website saya?', 'status'],
      ['Jam operasional layanan chat sampai jam berapa?', 'hours'],
      ['Bisa bicara dengan admin atau customer service?', 'human'],
      ['Apakah termasuk domain dan hosting?', 'hosting'],
      ['Apakah website bisa dioptimasi untuk SEO Google?', 'seo'],
      ['Apakah bisa buat website toko online?', 'services'],
    ];
    for (const [text, expected] of cases) {
      assert.equal(composer.analyzeQuestion(text), expected, `Pertanyaan: ${text}`);
    }
  });

  test('balasan harga menjawab pertanyaan spesifik, menyebut topik & nomor permintaan, tanpa mengarang angka', () => {
    const reply = composer.composeLocalReply({
      client: { name: 'Rina' },
      text: 'Saya mau tanya berapa estimasi biaya pembuatan website toko online?',
      category: 'question',
      existingProjects: [],
      request: { id: 77 },
      recentReplies: [],
    });
    assert.match(reply, /toko online/i);
    assert.match(reply, /estimasi|biaya/i);
    assert.ok(reply.includes('#77'));
    assert.doesNotMatch(reply, /Rp\s?\d/i, 'Tidak boleh mengarang nominal harga');
    assert.ok(reply.length > 60);
  });

  test('balasan berikutnya memilih variasi kalimat berbeda dan tidak mengulang pembuka', () => {
    const base = {
      client: { name: 'Rina' },
      text: 'Saya mau tanya berapa estimasi biaya pembuatan website toko online?',
      category: 'question',
      existingProjects: [],
      request: { id: 77 },
    };
    const first = composer.composeLocalReply({ ...base, recentReplies: [] });
    const second = composer.composeLocalReply({ ...base, recentReplies: [first] });
    assert.notEqual(first, second);
    assert.equal(first.toLowerCase().startsWith('untuk estimasi biaya'), true);
    assert.equal(second.toLowerCase().startsWith('untuk estimasi biaya'), false, 'Pembuka yang sama tidak dipakai ulang');
  });

  test('balasan status memakai data proyek nyata dan sapaan/terima kasih relevan', () => {
    const statusReply = composer.composeLocalReply({
      client: { name: 'Bu Sari' },
      text: 'Bagaimana status proyek website saya?',
      category: 'question',
      existingProjects: [{ id: 9, name: 'Website Toko Kopi', status: 'in_progress' }],
      request: { id: 55 },
      recentReplies: [],
    });
    assert.ok(statusReply.includes('Website Toko Kopi'));
    assert.match(statusReply, /sedang dikerjakan/i);
    assert.ok(statusReply.includes('#55'));

    const thanks = composer.composeLocalReply({ client: { name: 'Bu Sari' }, text: 'Terima kasih', category: 'thanks' });
    assert.match(thanks, /sama-sama/i);

    const greeting = composer.composeLocalReply({
      client: { name: 'Bu Sari' },
      text: 'Halo',
      category: 'greeting',
      now: new Date('2026-12-22T13:00:00Z'), // 20.00 WIB
    });
    assert.match(greeting, /selamat malam/i);

    const hoursReply = composer.composeLocalReply({
      client: { name: 'Tono' },
      text: 'Jam operasional layanan chat ini sampai jam berapa ya?',
      category: 'question',
      request: { id: 88 },
      operatingHours: { enabled: true, is_open: true, label: '08.00–24.00 WIB' },
    });
    assert.ok(hoursReply.includes('08.00–24.00 WIB'));
    assert.match(hoursReply, /jam operasional/i);
  });

  test('polishReplyText menghapus kalimat/kata berulang dan mencegah balasan identik', () => {
    const deduped = composer.polishReplyText(
      'Baik, pesan Anda sudah kami catat. Baik, pesan Anda sudah kami catat.\nWebsite website Anda akan kami tinjau.',
      [],
    );
    assert.equal(deduped.match(/pesan Anda sudah kami catat/g).length, 1);
    assert.doesNotMatch(deduped, /website website/i);

    const previous = 'Pesan Anda sudah kami catat dan akan ditindaklanjuti tim kami.';
    const varied = composer.polishReplyText(previous, [previous]);
    assert.notEqual(varied, previous);
    assert.ok(varied.length > previous.length);
  });

  test('prompt OpenAI memuat aturan profesional, anti-pengulangan, dan jam operasional', () => {
    const prompt = prompts.buildClientSupportPrompt({
      client: { id: 1, wa_phone: '628123', name: 'Rina' },
      projects: [],
      operatingHours: { enabled: true, label: '08.00–24.00 WIB' },
    });
    assert.ok(prompt.includes('08.00–24.00 WIB'));
    assert.match(prompt, /pertanyaan spesifik/i);
    assert.match(prompt, /diulang-ulang/i);
    assert.match(prompt, /jangan menyalin/i);
  });
});

describe('Efek mengetik WhatsApp', () => {
  test('jeda mengetik proporsional panjang teks dengan batas minimum & maksimum', () => {
    const cfg = { enabled: true, msPerChar: 35, minMs: 1200, maxMs: 4500 };
    assert.equal(typing.computeTypingDelayMs('Halo', cfg), 1200);
    assert.equal(typing.computeTypingDelayMs('x'.repeat(100), cfg), 3500);
    assert.equal(typing.computeTypingDelayMs('x'.repeat(500), cfg), 4500);
    assert.equal(typing.computeTypingDelayMs('x'.repeat(100), { ...cfg, enabled: false }), 0);
  });
});
