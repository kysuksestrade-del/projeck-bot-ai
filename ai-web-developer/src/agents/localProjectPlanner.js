/**
 * Perencana proyek untuk mode lokal (tanpa OpenAI).
 * Menganalisis kebutuhan proyek berbasis aturan lalu menentukan jenis aplikasi,
 * halaman, fitur, data, endpoint, dan kriteria penerimaan sebelum file dibuat.
 */

export const LOCAL_APP_TYPES = {
  company_profile: {
    label: 'Website Profil Bisnis / Landing Page',
    summary: 'Website profil responsif dengan hero, layanan, tentang, dan formulir kontak.',
    pages: ['Beranda', 'Layanan', 'Tentang', 'Kontak'],
    features: ['Hero & CTA', 'Daftar layanan', 'Bagian tentang', 'Formulir kontak tervalidasi', 'Menu mobile responsif'],
    entities: ['contact_messages'],
    dataStorage: 'File JSON data/messages.json (siap dimigrasikan ke MySQL)',
    endpoints: ['GET /api/health', 'POST /api/contact'],
    acceptance: [
      'Formulir kontak valid mengembalikan 201 dan pesan tersimpan',
      'Input tidak valid ditolak 422',
      'Halaman utama dan aset dapat diakses',
    ],
  },
  savings_tracker: {
    label: 'Aplikasi Tabungan / Penghitung Uang Harian',
    summary: 'Aplikasi pencatat uang masuk dan pengeluaran harian dengan saldo otomatis dan riwayat.',
    pages: ['Ringkasan', 'Catat Transaksi', 'Riwayat'],
    features: [
      'Form uang masuk & pengeluaran',
      'Tanggal dan tujuan pemakaian',
      'Saldo otomatis (masuk dikurangi keluar)',
      'Tolak pengeluaran melebihi saldo',
      'Riwayat, filter, dan hapus transaksi',
      'Penyimpanan localStorage',
    ],
    entities: ['savings_transactions'],
    dataStorage: 'localStorage browser (schema MySQL disiapkan untuk migrasi)',
    endpoints: ['GET /api/health', 'POST /api/contact'],
    acceptance: [
      'Saldo dihitung dari uang masuk dikurangi pengeluaran',
      'Riwayat menampilkan tanggal, tujuan, nominal, dan sisa saldo',
      'Aset dan backend tersedia serta lulus pengujian',
    ],
  },
  catalog_order: {
    label: 'Katalog Produk & Pemesanan',
    summary: 'Halaman katalog produk dengan formulir minat/pemesanan yang tercatat ke backend.',
    pages: ['Beranda', 'Katalog', 'Cara Pesan', 'Pesan'],
    features: [
      'Kartu katalog produk',
      'Formulir pesanan (nama, email, produk, jumlah, catatan)',
      'Validasi sisi klien & server',
      'Pesan tersimpan di backend',
      'Tidak mengarang harga/stok',
    ],
    entities: ['contact_messages', 'order_requests'],
    dataStorage: 'File JSON data/messages.json untuk pesan masuk',
    endpoints: ['GET /api/health', 'POST /api/contact'],
    acceptance: [
      'Formulir pesanan mengirim data tervalidasi ke backend',
      'Input tidak valid ditolak 422',
      'Katalog dan formulir tampil responsif',
    ],
  },
  booking: {
    label: 'Aplikasi Reservasi / Booking Jadwal',
    summary: 'Halaman layanan dengan formulir reservasi jadwal yang tercatat ke backend.',
    pages: ['Beranda', 'Layanan', 'Alur Reservasi', 'Booking'],
    features: [
      'Formulir reservasi (nama, email, layanan, tanggal, jam, catatan)',
      'Validasi tanggal & jam',
      'Pesan reservasi tersimpan di backend',
      'Alur reservasi jelas',
      'Tidak mengarang ketersediaan slot',
    ],
    entities: ['contact_messages', 'booking_requests'],
    dataStorage: 'File JSON data/messages.json untuk permintaan reservasi',
    endpoints: ['GET /api/health', 'POST /api/contact'],
    acceptance: [
      'Formulir reservasi mengirim data tervalidasi ke backend',
      'Input tidak valid ditolak 422',
      'Halaman dan aset dapat diakses',
    ],
  },
  portfolio_blog: {
    label: 'Portofolio & Blog / Artikel',
    summary: 'Halaman portofolio dengan pengelola artikel lokal (localStorage) dan formulir kontak.',
    pages: ['Beranda', 'Portofolio', 'Artikel', 'Kontak'],
    features: [
      'Galeri portofolio',
      'Tulis, tampilkan, dan hapus artikel lokal',
      'Penyimpanan artikel di localStorage',
      'Formulir kontak ke backend',
      'Tidak mengarang klaim klien',
    ],
    entities: ['contact_messages', 'portfolio_articles'],
    dataStorage: 'localStorage untuk artikel, JSON untuk pesan kontak',
    endpoints: ['GET /api/health', 'POST /api/contact'],
    acceptance: [
      'Artikel dapat ditambah dan ditampilkan tanpa XSS',
      'Formulir kontak valid mengembalikan 201',
      'Input tidak valid ditolak 422',
    ],
  },
  dashboard_crud: {
    label: 'Dashboard CRUD Sederhana',
    summary: 'Dashboard pengelolaan data/tugas dengan tambah, ubah status, cari, dan hapus.',
    pages: ['Ringkasan', 'Kelola Data', 'Panduan'],
    features: [
      'Form tambah data',
      'Ubah status selesai/aktif',
      'Pencarian dan filter',
      'Hapus data dengan konfirmasi',
      'Penyimpanan localStorage',
    ],
    entities: ['contact_messages', 'dashboard_items'],
    dataStorage: 'localStorage browser (schema MySQL disiapkan untuk migrasi)',
    endpoints: ['GET /api/health', 'POST /api/contact'],
    acceptance: [
      'Data dapat ditambah, diubah statusnya, dicari, dan dihapus',
      'Data tersimpan di localStorage tanpa innerHTML',
      'Backend health & validasi kontak lulus pengujian',
    ],
  },
};

export function getLocalAppPlanMeta(appType) {
  return LOCAL_APP_TYPES[appType] || LOCAL_APP_TYPES.company_profile;
}

/**
 * Menentukan jenis aplikasi dari nama, deskripsi, dan kebutuhan proyek.
 * Urutan aturan: tabungan -> profil eksplisit -> dashboard -> booking -> katalog -> portofolio/blog -> profil.
 */
export function detectLocalAppType(project = {}) {
  const text = `${project.name || ''} ${project.description || ''} ${project.requirements || ''}`.toLowerCase();

  const isFinanceApp =
    /(tabung|tabungan|menabung|celengan|uang\s+harian|menghitung\s+uang|hitung\s+uang|keuangan\s+harian|pencatatan\s+keuangan|dompet\s+harian)/.test(
      text,
    ) || (/(pengeluaran|pemasukan)/.test(text) && /(saldo|tabung|harian|catat|hitung)/.test(text));
  if (isFinanceApp) return 'savings_tracker';

  const explicitProfile = /(company\s*profile|profil\s+(perusahaan|bisnis|usaha|toko)|website\s+profil|landing\s*page)/.test(text);
  const isDashboard = /(dashboard|admin\s*panel|crud|inventaris|stok\s+barang|manajemen\s+(data|tugas|barang)|papan\s+tugas|task\s+management|todo\s*list|daftar\s+tugas|data\s+(siswa|barang|pegawai|karyawan|buku))/.test(
    text,
  );
  const isBooking = /(booking|reservasi|appointment|janji\s+temu|jadwal\s+(kunjungan|praktek|praktik|layanan|konsultasi)|reservasi\s+(ruang|kamar|meja)|sewa\s+(ruang|kendaraan|mobil)|klinik|salon|barbershop|bengkel|konsultasi\s+dokter)/.test(
    text,
  );
  const isCatalog = /(toko\s+online|katalog|produk|\bmenu\b|jualan|pesanan|keranjang|checkout|\border\b|beli|umkm|warung|resto|kafe|bakery|\btoko\b|fashion|baju|hijab|sepatu|elektronik)/.test(
    text,
  );
  const isPortfolioBlog = /(portofolio|portfolio|\bblog\b|artikel|berita|tulisan|fotografer|desainer|penulis|karya)/.test(text);
  const strongTransactional = /(toko\s+online|katalog|produk|keranjang|checkout|\border\b|beli|jualan|pesanan)/.test(text);

  if (explicitProfile && !isDashboard && !isBooking && !isPortfolioBlog && !strongTransactional) return 'company_profile';
  if (isDashboard) return 'dashboard_crud';
  if (isBooking) return 'booking';
  if (isCatalog) return 'catalog_order';
  if (isPortfolioBlog) return 'portfolio_blog';
  return 'company_profile';
}

export function analyzeLocalProject(project = {}) {
  const appType = detectLocalAppType(project);
  const meta = getLocalAppPlanMeta(appType);
  const name = String(project.name || 'Proyek Website').trim();
  const requirements = String(project.requirements || project.description || '').trim();

  return {
    appType,
    label: meta.label,
    summary: meta.summary,
    projectName: name,
    requirementExcerpt: requirements ? requirements.slice(0, 240) : '',
    pages: [...meta.pages],
    features: [...meta.features],
    entities: [...meta.entities],
    dataStorage: meta.dataStorage,
    endpoints: [...meta.endpoints],
    acceptance: [...meta.acceptance],
    securityChecklist: [
      'Escape semua data dinamis untuk mencegah XSS (tanpa innerHTML/eval)',
      'Validasi input di klien dan server (422 untuk input tidak valid)',
      'Cegah path traversal pada penyajian file statis',
      'Batasi ukuran body JSON dan kirim header nosniff/no-store',
      'Jangan menyimpan secret/kredensial di folder proyek',
    ],
    estimatedFiles: [
      'package.json',
      'README.md',
      'public/index.html',
      'public/styles.css',
      'public/app.js',
      'backend/server.js',
      'database/schema.sql',
      'tests/project.test.js',
    ],
  };
}

export function formatLocalPlanLines(plan) {
  if (!plan) return [];
  return [
    `- Jenis aplikasi: ${plan.label} (${plan.appType})`,
    `- Ringkasan: ${plan.summary}`,
    ...(plan.requirementExcerpt ? [`- Kebutuhan terbaca: ${plan.requirementExcerpt}`] : []),
    `- Halaman/bagian: ${plan.pages.join(', ')}`,
    `- Fitur utama: ${plan.features.join('; ')}`,
    `- Penyimpanan data: ${plan.dataStorage}`,
    `- Endpoint: ${plan.endpoints.join(', ')}`,
    `- Kriteria penerimaan: ${plan.acceptance.join('; ')}`,
    `- Checklist keamanan: ${plan.securityChecklist.join('; ')}`,
  ];
}
