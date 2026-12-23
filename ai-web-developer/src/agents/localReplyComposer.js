import { getOperatingHoursStatus } from '../services/operatingHoursService.js';
import { getTimeGreeting, getZonedTimeParts } from '../utils/operatingHours.js';

/**
 * Penyusun balasan lokal (tanpa OpenAI) yang:
 * - menjawab sesuai maksud pesan client (harga, durasi, status, layanan, dll.),
 * - memakai bahasa profesional dan tidak mengarang data,
 * - memilih variasi kalimat yang belum dipakai pada balasan terbaru agar tidak mengulang.
 */

const PROJECT_WORDS = [
  'website', 'web', 'landing', 'toko online', 'company profile', 'portofolio', 'portfolio',
  'undangan', 'aplikasi', 'apk', 'sistem', 'katalog', 'blog', 'e-commerce', 'ecommerce',
];

const BUILD_VERBS = [
  'buat', 'bikin', 'membuat', 'membangun', 'bangun', 'desain', 'rancang', 'pesan', 'order',
  'buatkan', 'bikinkan', 'pembuatan', 'pembikinan',
];

const FEATURE_VERBS = [
  'tambah', 'tambahkan', 'tambahin', 'revisi', 'ubah', 'ganti', 'update', 'upgrade',
  'integrasi', 'integrasikan', 'modifikasi',
];

const CONSULT_WORDS = [
  'harga', 'biaya', 'tarif', 'estimasi', 'berapa', 'tanya', 'konsultasi', 'paket', 'diskon',
  'promo', 'budget', 'anggaran', 'murah', 'mahal',
];

const CAPABILITY_CUES = [
  'bisa buat', 'bisa bikin', 'bisa buatkan', 'bisa bikinkan', 'bisa bantu', 'bisa mengerjakan',
  'menerima jasa', 'melayani jasa', 'layanan apa', 'jasa apa', 'apakah bisa', 'boleh tanya',
  'mau tanya', 'ingin tanya', 'tanya dong', 'bisa apa',
];

const QUESTION_CUES = [
  'cara', 'bagaimana', 'gimana', 'kapan', 'di mana', 'dimana', 'status', 'progres', 'progress',
  'sudah sampai', 'jam operasional', 'jam kerja', 'buka jam', 'tutup jam', 'berapa lama', 'durasi',
  'deadline', 'pembayaran', 'cicilan', 'domain', 'hosting', 'seo', 'fitur', 'layanan',
  'bicara dengan admin', 'bicara dengan manusia', 'hubungi admin', 'customer service', 'admin asli',
];

const PROJECT_STATUS_TEXT = Object.freeze({
  draft: 'masih berstatus draft',
  planning: 'masih dalam tahap perencanaan',
  in_progress: 'sedang dikerjakan',
  testing: 'sedang dalam tahap pengujian',
  review: 'sedang dalam tahap peninjauan',
  completed: 'sudah selesai dibangun dan lulus pengujian',
  maintenance: 'sudah selesai dan saat ini berada dalam tahap maintenance',
  on_hold: 'sedang ditahan sementara sambil menunggu penyesuaian',
  cancelled: 'telah dibatalkan',
});

function lowerText(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function hasAny(lower, words) {
  return words.some((word) => lower.includes(word));
}

export function detectCategory(text) {
  const lower = lowerText(text);

  if (hasAny(lower, [
    'error', 'bug', 'rusak', 'tidak bisa', 'gak bisa', 'ga bisa', 'nggak bisa', 'ngga bisa',
    'gagal', 'down', 'mati', 'lemot', 'lambat', 'tidak berfungsi', 'ga jalan', 'gak jalan',
    'tidak muncul', 'salah tampil', 'blank', 'tidak terbuka',
  ])) {
    return 'bug';
  }

  if (hasAny(lower, ['maintenance', 'perawatan', 'backup', 'pemeliharaan', 'perbaiki berkala', 'update berkala'])) {
    return 'maintenance';
  }

  const mentionsProject = hasAny(lower, PROJECT_WORDS);
  const featureRequest = hasAny(lower, FEATURE_VERBS) && !hasAny(lower, [
    'buat website', 'bikin website', 'membuat website', 'buatkan website', 'bikinkan website',
    'buat toko online', 'bikin toko online', 'buat aplikasi', 'bikin aplikasi',
    'buat sistem', 'bikin sistem', 'buat web', 'bikin web',
  ]);
  if (featureRequest) return 'feature';

  if (hasAny(lower, CONSULT_WORDS)) return 'question';
  if (hasAny(lower, CAPABILITY_CUES)) return 'question';

  const buildIntent = hasAny(lower, BUILD_VERBS) || hasAny(lower, [
    'butuh website', 'butuh web', 'ingin website', 'mau website', 'butuh aplikasi',
    'butuh sistem', 'ingin aplikasi', 'ingin sistem', 'mau aplikasi', 'mau sistem',
  ]);
  if (buildIntent && mentionsProject) return 'new_project';

  if (hasAny(lower, QUESTION_CUES)) return 'question';
  return 'other';
}

export function analyzeQuestion(text) {
  const lower = lowerText(text);

  if (hasAny(lower, [
    'jam operasional', 'jam kerja', 'buka jam', 'tutup jam', 'jam berapa', 'sampai jam',
    'buka sampai', 'hari libur', 'weekend', 'akhir pekan', '24 jam', 'jam buka',
  ])) return 'hours';

  if (hasAny(lower, [
    'berapa lama', 'berapa hari', 'berapa minggu', 'berapa bulan', 'durasi', 'deadline',
    'kapan selesai', 'kapan jadi', 'kapan bisa', 'kapan', 'target waktu', 'lama pengerjaan',
    'lama pembuatan', 'cepat selesai',
  ])) return 'timeline';

  if (hasAny(lower, [
    'pembayaran', 'cara bayar', 'bayar', 'dp', 'down payment', 'cicilan', 'transfer',
    'rekening', 'invoice', 'faktur', 'pelunasan',
  ])) return 'payment';

  if (hasAny(lower, ['harga', 'biaya', 'tarif', 'estimasi', 'berapa', 'paket', 'diskon', 'promo', 'budget', 'anggaran', 'murah', 'mahal'])) {
    return 'pricing';
  }

  if (hasAny(lower, ['status', 'progres', 'progress', 'sampai mana', 'sudah jadi', 'sudah selesai', 'perkembangan'])) {
    return 'status';
  }

  if (hasAny(lower, ['bicara dengan', 'hubungi', 'dihubungi', 'nomor telepon', 'no telp', 'telepon', 'admin', 'manusia', 'customer service', 'kontak', 'alamat kantor', 'email'])) {
    return 'human';
  }

  if (hasAny(lower, ['domain', 'hosting'])) return 'hosting';
  if (hasAny(lower, ['seo', 'google'])) return 'seo';
  if (hasAny(lower, ['keamanan', 'ssl', 'aman'])) return 'security';

  if (hasAny(lower, ['bisa buat', 'bisa bikin', 'bisa buatkan', 'bisa bikinkan', 'layanan', 'jasa', 'apakah bisa', 'bisa apa', 'menerima pembuatan', 'melayani'])) {
    return 'services';
  }

  return 'general';
}

function firstWords(text, count = 3) {
  return lowerText(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, count)
    .join(' ');
}

/**
 * Pilih variasi yang pembukanya belum dipakai pada balasan terbaru, lalu yang belum identik.
 */
export function selectVariant(variants, recentReplies = []) {
  const list = (variants || []).filter((item) => typeof item === 'string' && item.trim());
  if (!list.length) return '';
  const recent = (recentReplies || []).slice(-6).map((item) => String(item || '').trim()).filter(Boolean);
  const recentOpenings = new Set(recent.map((item) => firstWords(item, 3)));

  const freshOpening = list.find((item) => !recentOpenings.has(firstWords(item, 3)));
  if (freshOpening) return freshOpening;

  const freshExact = list.find((item) => !recent.includes(item));
  if (freshExact) return freshExact;

  return list[recent.length % list.length];
}

function normalizeForCompare(text) {
  return lowerText(text).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Membersihkan pengulangan kata/kalimat beruntun pada balasan (baik mode lokal maupun OpenAI). */
export function polishReplyText(text, recentReplies = []) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!raw) return '';

  const cleanedLines = [];
  for (const originalLine of raw.split('\n')) {
    const line = originalLine
      .replace(/[ \t]+/g, ' ')
      .replace(/\b([A-Za-zÀ-ÿ]+)(\s+\1\b)+/gi, '$1');

    if (!line.trim()) {
      if (cleanedLines.length && cleanedLines[cleanedLines.length - 1] !== '') cleanedLines.push('');
      continue;
    }

    // Hilangkan kalimat identik yang berurutan dalam satu baris.
    // Pisah hanya pada tanda baca yang diikuti spasi agar angka seperti "08.00" tidak terpotong.
    const pieces = line.split(/(?<=[.!?])\s+/).filter(Boolean);
    const kept = [];
    for (const rawPiece of pieces) {
      const piece = rawPiece.trim();
      if (!piece) continue;
      const prev = kept[kept.length - 1];
      if (prev && normalizeForCompare(prev) === normalizeForCompare(piece)) continue;
      kept.push(piece);
    }
    let merged = kept.join(' ').replace(/\s+$/, '');
    if (!merged.trim()) continue;

    const previousLine = cleanedLines[cleanedLines.length - 1];
    if (previousLine && normalizeForCompare(previousLine) === normalizeForCompare(merged)) continue;

    merged = merged.trim();
    cleanedLines.push(merged);
  }

  let result = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // Jangan kirim balasan yang persis sama dengan balasan terakhir; beri pembuka alternatif yang sopan.
  const lastReply = recentReplies.length ? normalizeForCompare(recentReplies[recentReplies.length - 1]) : '';
  if (lastReply && normalizeForCompare(result) === lastReply) {
    result = `Baik, saya tambahkan penjelasannya. ${result}`;
  }
  return result;
}

function buildNameSuffix(name, recentReplies = []) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return '';
  const lastReply = recentReplies.length ? String(recentReplies[recentReplies.length - 1] || '') : '';
  if (lastReply.toLowerCase().includes(cleanName.toLowerCase())) return '';
  return `, ${cleanName}`;
}

function extractServiceTopic(lower) {
  const topics = [
    ['toko online', 'toko online'],
    ['e-commerce', 'toko online'],
    ['ecommerce', 'toko online'],
    ['company profile', 'company profile'],
    ['profil perusahaan', 'company profile'],
    ['katalog', 'katalog produk'],
    ['landing', 'landing page'],
    ['portofolio', 'portofolio'],
    ['portfolio', 'portofolio'],
    ['undangan', 'undangan digital'],
    ['blog', 'blog'],
    ['aplikasi', 'aplikasi'],
    ['sistem', 'sistem'],
  ];
  const found = topics.find(([keyword]) => lower.includes(keyword));
  return found ? found[1] : null;
}

function extractMaintenanceNeeds(lower) {
  const needs = [];
  if (lower.includes('maintenance') || lower.includes('perawatan') || lower.includes('pemeliharaan')) {
    needs.push(lower.includes('rutin') ? 'maintenance rutin' : 'maintenance');
  }
  if (lower.includes('backup')) {
    const frequency = ['harian', 'mingguan', 'bulanan', 'tahunan'].find((word) => lower.includes(word));
    needs.push(frequency ? `backup ${frequency}` : 'backup');
  }
  if (lower.includes('update berkala')) needs.push('pembaruan berkala');
  return [...new Set(needs)];
}

function pickRelevantProject(existingProjects = []) {
  const active = existingProjects.filter((project) => project && project.status !== 'cancelled');
  if (!active.length) return null;
  const priority = ['in_progress', 'testing', 'review', 'planning', 'on_hold', 'maintenance', 'completed', 'draft'];
  for (const status of priority) {
    const found = active.find((project) => project.status === status);
    if (found) return found;
  }
  return active[0];
}

function pickLatestProject(existingProjects = []) {
  return (existingProjects || []).find((project) => project && project.status !== 'cancelled') || null;
}

function requestLabel(request) {
  return request?.id ? `#${request.id}` : null;
}

function composeGreeting({ greeting, nameSuffix, name }) {
  const variants = [
    `${greeting}${nameSuffix}. Terima kasih telah menghubungi kami. Ada yang bisa kami bantu terkait kebutuhan website atau proyek Anda?`,
    `Halo${nameSuffix}, ${greeting.toLowerCase()}. Silakan sampaikan kebutuhan atau pertanyaan Anda tentang website; kami akan bantu arahkan.`,
    `${greeting}, ${name || 'Bapak/Ibu'}. Kami siap membantu. Apakah ada kebutuhan website baru atau kendala pada proyek yang sedang berjalan?`,
    `Halo${nameSuffix}. Terima kasih sudah menyapa kami. Ceritakan saja kebutuhan atau pertanyaan Anda, nanti kami tindak lanjuti dengan tepat.`,
  ];
  return variants;
}

function composeThanks({ nameSuffix }) {
  return [
    `Sama-sama${nameSuffix}. Senang bisa membantu; jika masih ada yang perlu ditanyakan, silakan sampaikan.`,
    `Dengan senang hati${nameSuffix}. Semoga informasinya jelas; kami siap membantu bila ada kebutuhan berikutnya.`,
    `Senang bisa membantu${nameSuffix}. Jangan ragu menghubungi kami lagi jika ada hal lain yang perlu didiskusikan.`,
    `Baik${nameSuffix}, terima kasih kembali. Kami tunggu kabar berikutnya bila ada kebutuhan atau pertanyaan baru.`,
  ];
}

function composeSmallTalk(kind, { nameSuffix }) {
  if (kind === 'kabar') {
    return [
      `Kabar baik, terima kasih sudah bertanya. Ada yang bisa kami bantu terkait website atau proyek Anda?`,
      `Baik dan siap membantu. Semoga hari Anda lancar; apakah ada kebutuhan website yang ingin didiskusikan?`,
      `Terima kasih, saya baik. Silakan sampaikan pertanyaan atau kebutuhan Anda seputar website, nanti kami bantu.`,
    ];
  }
  return [
    `Saya asisten virtual yang membantu mencatat kebutuhan dan pertanyaan seputar layanan website. Untuk hal yang memerlukan keputusan tim, saya akan meneruskannya kepada admin.`,
    `Saya bukan orang, melainkan asisten otomatis di chat ini. Tugas saya membantu memahami kebutuhan Anda dan mencatatnya untuk ditindaklanjuti tim kami.`,
    `Saya asisten AI yang melayani pesan di nomor ini. Silakan ceritakan kebutuhan atau kendala Anda; jika perlu, saya akan sambungkan ke tim melalui catatan permintaan.`,
  ];
}

function composeNewProject({ nameSuffix, request, autoProject, existingProjects }) {
  const id = requestLabel(request);
  const idText = id ? `nomor ${id}` : 'catatan kami';
  const idTextShort = id || 'baru';
  const project = autoProject?.project || null;
  const projectName = project?.name || null;
  const mentioned = existingProjects?.length ? 'Kami juga sudah memiliki catatan proyek Anda sebelumnya.' : '';

  if (autoProject?.created && autoProject.build_started && project) {
    const name = projectName;
    return [
      `Terima kasih${nameSuffix}, permintaan Anda sudah tercatat dengan ${idText}. Proyek "${name}" sedang dikerjakan secara otomatis di latar belakang. Setelah selesai dan lulus pengujian, kami akan mengirim kabar melalui chat ini; Anda tidak perlu melakukan langkah tambahan.`,
      `Permintaan ${idTextShort} sudah kami terima, dan proyek "${name}" langsung dibangun secara otomatis. Saat ini prosesnya berjalan di latar belakang. Begitu selesai dan lulus pengujian, notifikasinya akan kami kirim ke chat ini.`,
      `Baik${nameSuffix}, kebutuhan Anda sudah dicatat sebagai permintaan ${idTextShort}. Kami sedang membangun proyek "${name}" secara otomatis. Hasilnya akan kami kabari setelah selesai dan lulus pengujian.`,
    ];
  }

  if (autoProject?.linked_existing && project) {
    return [
      `Permintaan ${idTextShort} sudah tercatat dan kami tautkan ke proyek "${projectName}" yang sedang berjalan. Detail tambahan ini akan ditinjau bersama proyek tersebut.`,
      `Terima kasih${nameSuffix}, kebutuhan tambahan sudah kami simpan pada permintaan ${idTextShort}. Kami tautkan ke proyek "${projectName}" agar tidak ada pekerjaan ganda; tim akan meninjaunya.`,
      `Baik${nameSuffix}, permintaan ${idTextShort} kami tautkan ke proyek "${projectName}" yang masih dalam pengerjaan. Mohon ditunggu kabar berikutnya dari tim kami.`,
    ];
  }

  if (autoProject?.created && project) {
    return [
      `Permintaan ${idTextShort} sudah tercatat dan proyek "${projectName}" telah dibuat. Pembangunan otomatis belum dapat dimulai saat ini; tim kami akan segera menindaklanjuti.`,
      `Baik${nameSuffix}, kebutuhan Anda sudah kami catat pada permintaan ${idTextShort} dan proyek "${projectName}" sudah disiapkan. Proses build belum berjalan otomatis, sehingga tim akan mengambil alih langkah berikutnya.`,
      `Terima kasih${nameSuffix}, proyek "${projectName}" sudah terdaftar dari permintaan ${idTextShort}. Saat ini pembangunan otomatis belum dimulai; tim kami akan mengabari perkembangan selanjutnya.`,
    ];
  }

  return [
    `Terima kasih${nameSuffix}, kebutuhan Anda sudah tercatat dengan ${idText}. Tim kami akan menindaklanjuti permintaan ini.${mentioned ? ` ${mentioned}` : ''} Agar hasilnya sesuai harapan, boleh lengkapi nama bisnis, fitur utama yang wajib ada, referensi gaya, dan target waktu pengerjaan?`,
    `Permintaan ${idTextShort} sudah kami simpan untuk ditinjau tim. Silakan tambahkan informasi mengenai tujuan website, fitur yang diinginkan, serta contoh tampilan yang Anda sukai agar pengerjaannya lebih terarah.`,
    `Baik${nameSuffix}, kebutuhan Anda sudah kami catat pada permintaan ${idTextShort}. Tim akan segera meninjau langkah berikutnya; sementara itu, mohon lengkapi gambaran fitur utama dan target waktunya bila sudah ada.`,
  ];
}

function composeBug({ nameSuffix, request, relatedProject }) {
  const id = requestLabel(request);
  const reqNote = id ? ` pada permintaan ${id}` : '';
  const projectNote = relatedProject?.name ? ` untuk proyek "${relatedProject.name}"` : '';
  return [
    `Terima kasih${nameSuffix} atas laporannya. Kendala tersebut sudah kami catat${reqNote}${projectNote}. Agar penanganannya tepat, boleh lengkapi langkah yang memicu masalah, halaman atau fitur yang terdampak, serta pesan error yang muncul? Tim teknis kami akan menindaklanjuti.`,
    `Laporan tentang kendala ini sudah kami terima dan catat${reqNote}${projectNote}. Untuk mempercepat pemeriksaan, mohon sebutkan bagian mana yang bermasalah, kapan mulai terjadi, dan bunyi pesan error bila ada. Tim teknis akan mengeceknya.`,
    `Kami sudah mencatat gangguan yang Anda alami${reqNote}${projectNote}. Boleh dibantu dengan detail langkah reproduksi, perangkat atau browser yang dipakai, dan tangkapan layar pesan error? Setelah itu tim teknis dapat menelusuri penyebabnya.`,
  ];
}

function composeFeature({ nameSuffix, request, relatedProject }) {
  const id = requestLabel(request);
  const reqNote = id ? ` pada permintaan ${id}` : '';
  const projectNote = relatedProject?.name ? ` untuk proyek "${relatedProject.name}"` : '';
  return [
    `Permintaan penambahan atau perubahan fitur sudah tercatat${reqNote}${projectNote}. Boleh dijelaskan perilaku fitur yang diinginkan, cara kerjanya, dan seberapa mendesak kebutuhan ini? Tim akan meninjau sebelum pengerjaan.`,
    `Terima kasih${nameSuffix}, usulan fitur Anda sudah kami simpan${reqNote}${projectNote}. Agar tim bisa menilai ruang lingkupnya, mohon uraikan fitur yang dimaksud beserta contoh penggunaan atau prioritas waktunya.`,
    `Baik${nameSuffix}, kebutuhan fitur ini sudah masuk catatan${reqNote}${projectNote}. Silakan tambahkan detail alur yang diharapkan dan fitur mana yang paling utama untuk dikerjakan lebih dulu.`,
  ];
}

function composeMaintenance({ nameSuffix, request, relatedProject, lower }) {
  const id = requestLabel(request);
  const reqNote = id ? ` pada permintaan ${id}` : '';
  const projectNote = relatedProject?.name ? ` untuk proyek "${relatedProject.name}"` : '';
  const needs = extractMaintenanceNeeds(lower);
  const needsText = needs.length ? ` terkait ${needs.join(' dan ')}` : '';
  return [
    `Kebutuhan maintenance${needsText} sudah kami catat${reqNote}${projectNote}. Tim akan menyiapkan jadwal pemeriksaan dan backup yang sesuai. Adakah bagian atau periode tertentu yang ingin diprioritaskan?`,
    `Terima kasih${nameSuffix}, permintaan perawatan${needsText} sudah kami terima${reqNote}${projectNote}. Kami akan menindaklanjuti dengan menyusun jadwal dan lingkup pengecekan; mohon infokan bila ada fitur yang paling perlu dijaga.`,
    `Baik${nameSuffix}, kebutuhan pemeliharaan${needsText} sudah tercatat${reqNote}${projectNote}. Tim akan meninjau kebutuhan tersebut dan mengabari rencana perawatan berikutnya.`,
  ];
}

function composeQuestion({ nameSuffix, request, existingProjects, text, now, operatingHours = null }) {
  const lower = lowerText(text);
  const type = analyzeQuestion(text);
  const topic = extractServiceTopic(lower);
  const id = requestLabel(request);
  const reqNote = id ? ` Pertanyaan Anda sudah tercatat pada permintaan ${id}.` : '';
  const hours = operatingHours || getOperatingHoursStatus(now);
  const hoursWindow = hours.enabled ? hours.label : null;

  if (type === 'pricing') {
    const subject = topic ? `website ${topic}` : 'website';
    const ask = 'Agar estimasi yang diberikan sesuai, boleh lengkapi fitur utama yang wajib ada, jumlah halaman, serta target waktu pengerjaannya?';
    return [
      `Untuk estimasi biaya ${subject}, kami belum dapat menyebut angka pasti sebelum ruang lingkupnya jelas.${reqNote} ${ask} Setelah itu tim kami akan menyiapkan estimasi yang sesuai.`,
      `Biaya pembuatan ${subject} bergantung pada jumlah halaman, fitur, dan tingkat kustomisasi yang dibutuhkan.${reqNote} ${ask} Kami akan mengonfirmasi kisaran biayanya setelah detailnya lengkap.`,
      `Soal harga ${subject}, kami perlu memahami kebutuhan Anda lebih dahulu agar angka yang diberikan bukan sekadar perkiraan.${reqNote} ${ask} Tim kami akan menindaklanjuti dengan rincian estimasi.`,
    ];
  }

  if (type === 'timeline') {
    const subject = topic ? `website ${topic}` : 'website';
    const ask = 'Boleh informasikan fitur utama yang diinginkan dan target waktu yang Anda harapkan?';
    return [
      `Durasi pengerjaan ${subject} bergantung pada jumlah halaman, fitur, dan kesiapan konten.${reqNote} ${ask} Tim kami akan mengonfirmasi jadwal yang realistis setelah ruang lingkupnya jelas.`,
      `Untuk target waktu ${subject}, kami belum dapat memastikan tanggal selesai sebelum kebutuhannya terukur.${reqNote} ${ask} Setelah itu kami akan menyampaikan perkiraan jadwal yang dapat dipegang.`,
      `Waktu pengerjaan ${subject} menyesuaikan kompleksitas fitur dan revisi yang dibutuhkan.${reqNote} ${ask} Tim akan menyusun jadwal kerja berdasarkan detail tersebut.`,
    ];
  }

  if (type === 'payment') {
    return [
      `Skema pembayaran dan ketentuannya akan dijelaskan tim kami setelah ruang lingkup pekerjaan disepakati.${reqNote} Belum ada ketentuan pembayaran yang dapat kami pastikan melalui chat ini. Boleh dijelaskan kebutuhan proyeknya agar tim menyiapkan informasi yang sesuai?`,
      `Untuk cara pembayaran, kami belum dapat menetapkan ketentuan sebelum lingkup pekerjaan jelas.${reqNote} Tim akan menyampaikan opsi pembayaran yang berlaku setelah kebutuhan Anda ditinjau.`,
      `Kami belum dapat mengonfirmasi detail pembayaran pada tahap ini.${reqNote} Silakan ceritakan rencana proyek Anda, nanti tim kami akan menjelaskan skema pembayaran yang berlaku.`,
    ];
  }

  if (type === 'hours') {
    if (hours.enabled) {
      return [
        `Bot kami melayani balasan otomatis setiap hari pukul ${hoursWindow}${hours.is_open ? ', dan saat ini sedang dalam jam operasional' : ', dan saat ini sedang di luar jam operasional'}. Di luar jam tersebut, pesan Anda tetap tersimpan dan akan ditindaklanjuti tim pada jam operasional berikutnya.`,
        `Jam operasional layanan chat kami adalah ${hoursWindow} setiap hari.${hours.is_open ? ' Saat ini kami sedang melayani.' : ' Saat ini di luar jam operasional, sehingga balasan otomatis akan aktif kembali pada jam buka.'}`,
        `Kami melayani pesan secara otomatis pada ${hoursWindow}.${hours.is_open ? '' : ' Karena sekarang di luar jam tersebut, pesan Anda akan ditindaklanjuti saat jam operasional berikutnya.'}`,
      ];
    }
    return [
      'Bot kami melayani balasan otomatis setiap hari tanpa batas jam operasional. Silakan sampaikan kebutuhan atau pertanyaan Anda.',
      'Layanan chat otomatis kami tersedia sepanjang hari. Ada yang bisa kami bantu terkait website atau proyek Anda?',
    ];
  }

  if (type === 'status') {
    const project = pickRelevantProject(existingProjects);
    if (project) {
      const statusText = PROJECT_STATUS_TEXT[project.status] || `berstatus ${project.status}`;
      return [
        `Status proyek "${project.name}" saat ini ${statusText}.${reqNote} Jika ada bagian yang ingin dipastikan, silakan sampaikan.`,
        `Berdasarkan data terbaru kami, proyek "${project.name}" ${statusText}.${reqNote} Ada hal lain yang ingin Anda ketahui tentang proyek ini?`,
        `Proyek "${project.name}" ${statusText}.${reqNote} Tim akan mengabari perkembangan berikutnya bila ada pembaruan.`,
      ];
    }
    return [
      `Saat ini belum ada proyek aktif yang tercatat di akun Anda.${reqNote} Jika Anda berencana memulai proyek website, silakan ceritakan kebutuhannya.`,
      `Kami belum menemukan data proyek yang sedang berjalan untuk akun ini.${reqNote} Boleh dijelaskan proyek yang Anda maksud agar kami bantu periksa?`,
    ];
  }

  if (type === 'human') {
    const hoursNote = hours.enabled
      ? `Tim melayani pesan pada ${hoursWindow}${hours.is_open ? '' : ' dan saat ini sedang di luar jam operasional'}.`
      : 'Tim melayani pesan setiap hari.';
    return [
      `Tentu, pesan Anda akan kami teruskan kepada tim.${reqNote} ${hoursNote} Boleh dijelaskan kebutuhan atau kendala yang ingin disampaikan kepada tim?`,
      `Baik${nameSuffix}, kami bantu sampaikan ke tim terkait.${reqNote} ${hoursNote} Mohon uraikan pokok permasalahannya agar tim dapat menindaklanjuti dengan tepat.`,
      `Pesan untuk tim sudah kami catat.${reqNote} ${hoursNote} Silakan tambahkan informasi yang perlu diketahui tim, seperti kendala atau permintaan spesifik Anda.`,
    ];
  }

  if (type === 'hosting') {
    return [
      `Untuk domain dan hosting, tim kami dapat membantu menyiapkan serta mengarahkannya ke website Anda.${reqNote} Apakah Anda sudah memiliki domain atau hosting sendiri, atau ingin dibantu dari awal?`,
      `Kebutuhan domain dan hosting akan disesuaikan dengan jenis website Anda.${reqNote} Boleh informasikan apakah sudah ada domain yang terdaftar dan perkiraan kebutuhan ruang penyimpanannya?`,
    ];
  }

  if (type === 'seo') {
    return [
      `Struktur dasar SEO seperti judul halaman, deskripsi, kecepatan akses, dan tampilan mobile dapat diterapkan pada website Anda.${reqNote} Apakah ada kata kunci atau halaman tertentu yang ingin diprioritaskan?`,
      `Untuk optimasi mesin pencari, kami dapat menyiapkan fondasi teknis dan konten yang ramah SEO.${reqNote} Boleh dijelaskan target audiens atau kata kunci utama bisnis Anda?`,
    ];
  }

  if (type === 'security') {
    return [
      `Aspek keamanan dasar seperti sertifikat SSL dan validasi formulir dapat disiapkan sesuai kebutuhan website.${reqNote} Apakah ada kebutuhan keamanan khusus yang ingin Anda tekankan?`,
      `Keamanan website akan disesuaikan dengan jenis data yang ditangani.${reqNote} Boleh dijelaskan fitur atau data apa yang perlu mendapat perlindungan lebih?`,
    ];
  }

  if (type === 'services') {
    const topic = extractServiceTopic(lower);
    if (topic) {
      return [
        `Bisa${nameSuffix}. Untuk ${topic}, kami dapat membantu mulai dari perancangan struktur, desain, hingga implementasi fiturnya.${reqNote} Boleh dijelaskan gambaran singkat bisnis Anda, fitur utama yang diinginkan, dan target waktunya?`,
        `Tentu bisa. Kami melayani pembuatan ${topic}, termasuk penyesuaian tampilan dan fitur sesuai kebutuhan.${reqNote} Silakan ceritakan ruang lingkup yang Anda bayangkan agar tim dapat menyiapkan langkah berikutnya.`,
        `Untuk ${topic}, layanan kami mencakup penyusunan struktur, desain, dan pengembangan fitur.${reqNote} Mohon infokan kebutuhan utama dan referensi yang Anda sukai.`,
      ];
    }
    return [
      `Bisa. Kami melayani pembuatan company profile, landing page, katalog produk, toko online, hingga website portofolio.${reqNote} Jenis website mana yang sedang Anda pertimbangkan, dan fitur apa saja yang wajib ada di dalamnya?`,
      `Tentu, kami menerima pembuatan berbagai jenis website sesuai kebutuhan bisnis.${reqNote} Boleh dijelaskan jenis usaha Anda dan fitur utama yang diinginkan?`,
    ];
  }

  return [
    `Pertanyaan Anda sudah kami catat.${reqNote} Agar jawabannya tepat, boleh dijelaskan sedikit lebih rinci tentang kebutuhan atau proyek yang Anda maksud?`,
    `Terima kasih${nameSuffix}, pertanyaan Anda sudah kami terima.${reqNote} Mohon tambahkan konteks atau detail yang relevan agar tim kami dapat memberikan jawaban yang sesuai.`,
    `Kami sudah mencatat pertanyaan tersebut.${reqNote} Boleh diperjelas bagian mana yang paling ingin Anda ketahui agar penjelasan berikutnya lebih tepat sasaran?`,
  ];
}

function composeOther({ nameSuffix, request, text }) {
  const id = requestLabel(request);
  const reqNote = id ? ` pada permintaan ${id}` : '';
  const lower = lowerText(text);
  const ask = lower.includes('toko') || lower.includes('usaha') || lower.includes('bisnis')
    ? 'Boleh diceritakan sedikit tentang usaha Anda dan hasil yang diharapkan dari website-nya?'
    : 'Boleh dijelaskan kebutuhan atau kendala yang Anda hadapi beserta hasil yang diharapkan?';
  return [
    `Terima kasih${nameSuffix}, pesan Anda sudah kami terima dan catat${reqNote}. ${ask}`,
    `Pesan Anda sudah tercatat${reqNote}. ${ask} Setelah itu tim kami dapat menindaklanjuti dengan tepat.`,
    `Kami sudah menerima informasi dari Anda${reqNote}. ${ask} Tim akan membantu menyusun langkah berikutnya.`,
  ];
}

/**
 * Menyusun balasan lokal yang sesuai konteks pesan.
 * @param {object} params
 * @param {'greeting'|'thanks'|'smalltalk'|string} params.category
 */
export function composeLocalReply({
  client = null,
  text = '',
  category = 'other',
  existingProjects = [],
  request = null,
  autoProject = null,
  recentReplies = [],
  now = new Date(),
  smallTalkKind = null,
  operatingHours = null,
}) {
  const recent = Array.isArray(recentReplies) ? recentReplies : [];
  const name = client?.name ? String(client.name).trim() : '';
  const nameSuffix = buildNameSuffix(name, recent);
  const timezone = getOperatingHoursStatus(now).timezone;
  const { hour } = getZonedTimeParts(now, timezone);
  const greeting = getTimeGreeting(hour);
  const lower = lowerText(text);

  let variants;
  if (category === 'greeting') {
    variants = composeGreeting({ greeting, nameSuffix, name });
  } else if (category === 'thanks') {
    variants = composeThanks({ nameSuffix });
  } else if (category === 'smalltalk') {
    variants = composeSmallTalk(smallTalkKind || 'identity', { nameSuffix });
  } else if (category === 'new_project') {
    variants = composeNewProject({ nameSuffix, request, autoProject, existingProjects });
  } else if (category === 'bug') {
    variants = composeBug({ nameSuffix, request, relatedProject: pickLatestProject(existingProjects) });
  } else if (category === 'feature') {
    variants = composeFeature({ nameSuffix, request, relatedProject: pickLatestProject(existingProjects) });
  } else if (category === 'maintenance') {
    variants = composeMaintenance({ nameSuffix, request, relatedProject: pickLatestProject(existingProjects), lower });
  } else if (category === 'question') {
    variants = composeQuestion({ nameSuffix, request, existingProjects, text, now, operatingHours });
  } else {
    variants = composeOther({ nameSuffix, request, text });
  }

  return polishReplyText(selectVariant(variants, recent), recent);
}
