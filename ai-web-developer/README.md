# AI Web Developer Agent

Sistem agen pengembangan website untuk digital agency: menerima kebutuhan client lewat **WhatsApp**, mencatat setiap permintaan, membangun website lewat **agen developer**, menguji otomatis di sandbox, menangani masalah (problem solving), melakukan **maintenance terjadwal + backup + laporan**, dan menyediakan **dashboard admin**.

> Prinsip utama: sistem tidak mengarang hasil. Setiap pekerjaan (build, test, perbaikan, deployment, maintenance) dicatat di `ai_activity_logs`, `project_reports`, dan `maintenance_logs`. Jika kredensial eksternal belum diisi, sistem berjalan dalam **mode lokal / dry-run** dan melaporkan apa adanya.

---

## Status Pengerjaan

| Phase | Nama | Status |
| --- | --- | --- |
| 1 | Backend Foundation (Express, config, DB pool, health, error handling) | Selesai |
| 2 | Database (10 tabel, foreign key, setup & check) | Selesai |
| 3 | WhatsApp Integration (webhook, simulator, balasan admin, dry-run) | Selesai |
| 4 | OpenAI Integration (function calling / tool loop, prompt agen) | Selesai |
| 5 | Developer Agent (tulis/baca/edit file, testing sandbox, GitHub, persiapan deployment) | Selesai |
| 6 | Problem Solving (analisis & perbaikan bug, laporan jujur) | Selesai |
| 7 | Maintenance (tugas terjadwal, backup, laporan, scheduler) | Selesai |
| 8 | Admin Dashboard (HTML/CSS/JS di `/admin/`) | Selesai |

Seluruh phase sudah terpasang dan diuji (`npm test`: 98 test lulus, termasuk alur end-to-end mode lokal, auto-build dari chat, webhook WhatsApp, pipeline pesan Bot WhatsApp QR, jam operasional, kualitas balasan, pembuatan file proyek otomatis & editor file admin, penamaan folder proyek ringkas, skill senior developer mode lokal (6 jenis aplikasi, quality gate, laporan rencana), serta pengujian keamanan: header/CSP, CORS, rate limit 429, SSRF, dan webhook fail-closed).

Ditambah fitur operasional:

- **Bot WhatsApp (scan QR / WhatsApp Web)**: selain Cloud API Meta, bot bisa tersambung nyata ke WhatsApp dengan scan QR dari HP di dashboard. Pesan dari nomor lain otomatis dibalas AI, tercatat di dashboard, dan permintaan proyek baru langsung dibangun. Sesi login tersimpan di `auth_info_baileys/` (tidak di-commit).
- **Auto-build dari chat/WhatsApp**: setiap permintaan `new_project` otomatis dibuatkan proyek dan langsung dibangun di background (tanpa klik "Jadikan Proyek"), lalu client otomatis menerima notifikasi berisi tautan pratinjau.
- **Dashboard live**: daftar pesan masuk, percakapan, request, dan proyek di dashboard diperbarui otomatis setiap ±3,5 detik tanpa refresh manual, termasuk pesan yang masuk lewat webhook WhatsApp asli maupun Bot QR.
- **Jam operasional bot 20.00–24.00 WIB**: diatur lewat `.env` (`BOT_TIMEZONE`, `BOT_ACTIVE_START`, `BOT_ACTIVE_END`). Di luar jam tersebut bot tidak membalas otomatis dan tidak memicu auto-build; pesan masuk tetap tersimpan di percakapan.
- **Balasan profesional & kontekstual**: bahasa disesuaikan dengan pertanyaan client (harga, durasi, status proyek, pembayaran, layanan, maintenance, dll.), memakai variasi kalimat, dan menghapus pengulangan kata/kalimat.
- **Efek mengetik**: Bot QR mengirim presence `composing` (terlihat "mengetik..." di WhatsApp) sebelum mengirim balasan, lalu `paused`; dashboard menampilkan animasi titik-titik mengetik dan efek mesin ketik pada balasan terbaru.

---

## Teknologi

- Node.js >= 20 (ES Modules) + Express 5
- MySQL 8 (`mysql2/promise`, `SET time_zone = '+00:00'`)
- OpenAI API (Function Calling) — opsional
- WhatsApp Cloud API (Meta) — opsional (jalur resmi)
- Bot WhatsApp via WhatsApp Web/Baileys + `qrcode` + `pino` — login scan QR, alternatif tanpa Meta Cloud API
- GitHub REST API — opsional
- Axios, dotenv, helmet, cors, morgan, express-rate-limit
- Dashboard: HTML + CSS + JavaScript vanilla (tanpa build step)
- Testing: `node --test` + Supertest

---

## Prasyarat

- Node.js >= 20
- MySQL 8.x berjalan di `127.0.0.1:3306` (contoh: Laragon) dengan user aplikasi terbatas (mis. `aiwd_app`; hanya `SELECT, INSERT, UPDATE, DELETE` pada database aplikasi, bukan `root`)
- (Opsional) `mysqldump` untuk backup — jika tidak ada, sistem memakai dump SQL berbasis JavaScript

---

## Quick Start

```powershell
cd "C:\Users\Hype AMD\Documents\Default Project\ai-web-developer"
npm install
```

### 1. Environment

File `.env` sudah tersedia untuk lingkungan lokal (berisi `ADMIN_API_KEY`, `WHATSAPP_VERIFY_TOKEN`, konfigurasi MySQL). Jika memulai dari nol:

```powershell
Copy-Item .env.example .env
# lalu isi ADMIN_API_KEY, DB_*, dan WHATSAPP_VERIFY_TOKEN
```

### 2. Siapkan database (idempoten, aman dijalankan ulang)

```powershell
npm run db:setup
npm run db:check
```

`db:setup` membuat database `ai_web_developer`, 10 tabel, 15 foreign key, dan otomatis memigrasikan kolom `project_requests.source` (menambah nilai `website`) pada database lama.

> `db:setup` membutuhkan hak admin database (DDL). Karena `DB_USER` aplikasi sengaja dibatasi DML saja, jalankan dengan akun admin sementara, misalnya di PowerShell: `$env:DB_ADMIN_USER='root'; $env:DB_ADMIN_PASSWORD=''; npm run db:setup` (kosongkan lagi setelah selesai). Contoh membuat user aplikasi: `CREATE USER 'aiwd_app'@'127.0.0.1' IDENTIFIED BY '<password-kuat>'; GRANT SELECT, INSERT, UPDATE, DELETE ON ai_web_developer.* TO 'aiwd_app'@'127.0.0.1';`

### 3. Jalankan server

```powershell
npm run dev     # node --watch
# atau
npm start
```

Server berjalan di `http://localhost:3000` dan scheduler maintenance aktif (dapat dimatikan dengan `SCHEDULER_ENABLED=false`). Secara default `HOST=127.0.0.1`, jadi server hanya dapat diakses dari komputer ini; isi `HOST=0.0.0.0` hanya bila memang ingin membuka akses LAN (lihat bagian Keamanan).

### 4. Buka dashboard

- URL: `http://localhost:3000/admin/`
- Login memakai nilai **`ADMIN_API_KEY`** dari file `.env` (kunci disimpan di `sessionStorage` browser dan dikirim lewat header `x-admin-key`).

### Menyalakan & mematikan lokal sendiri (tanpa terminal)

Semua layanan berjalan **lokal di laptop ini** (bukan server orang lain): aplikasi Node.js di `localhost:3000` dan database MySQL Laragon di `127.0.0.1:3306` (data di `C:\laragon\data\mysql-8`).

- **`start-local.bat`** (klik 2x di folder `ai-web-developer`): menyalakan MySQL lokal bila mati, menjalankan server aplikasi di jendela **AI Web Developer Server**, menunggu sampai sehat, lalu membuka dashboard di browser.
- **`stop-local.bat`** (klik 2x): mematikan server aplikasi (port 3000) dan MySQL lokal dengan rapi. Data tidak hilang.
- **`run-server.bat`**: dijalankan otomatis oleh `start-local.bat`; bisa juga dipakai manual untuk menjalankan server di jendela sendiri. Tutup jendelanya atau tekan `Ctrl+C` untuk menghentikan server.
- **`autostart-on.bat`** (klik 2x): memasang autostart Windows untuk user ini. Setiap login Windows, `start-local.bat --no-browser` dijalankan otomatis (shortcut di folder Startup): MySQL dinyalakan bila mati, server dijalankan di jendela **AI Web Developer Server** (minimized), tanpa membuka browser. Tidak perlu hak Admin.
- **`autostart-off.bat`** (klik 2x): melepas autostart (menghapus shortcut Startup). Server/MySQL yang sedang berjalan tetap hidup; matikan dengan `stop-local.bat` bila perlu.
- **`start-local.bat --no-browser`**: varian yang dipakai autostart; melewati langkah membuka dashboard dan menjalankan jendela server dalam keadaan minimized.
- Manual: nyalakan MySQL lewat **Laragon → Start All**, lalu di folder `ai-web-developer` jalankan `npm start` (Ctrl+C untuk berhenti). Atau matikan lewat **Laragon → Stop All**.

### 5. Uji tanpa WhatsApp/OpenAI asli

Buka menu **Simulator WA** di dashboard, isi nomor, nama, dan pesan (mis. "Halo, saya ingin membuat website company profile untuk toko kue saya."), lalu kirim. Pesan, balasan agen, permintaan proyek, proyek baru, dan aktivitas tercatat nyata di database:

- Permintaan proyek baru (`new_project`) **otomatis dibuatkan proyek dan dibangun di background**. Panel **Hasil** menampilkan kartu **Proyek Otomatis** (status, tombol **Buka Proyek** dan **Buka Pratinjau**); statusnya ikut diperbarui sampai build selesai.
- Setelah build selesai dan lulus pengujian, balasan notifikasi otomatis dikirim ke percakapan client (dry-run tersimpan di percakapan).
- Kartu **Pesan Masuk Terbaru** di halaman Simulator dan halaman Percakapan/Request/Proyek/Overview menampilkan data baru secara otomatis tanpa refresh manual.
- Alur manual lama tetap tersedia: matikan `AUTO_BUILD_FROM_CHAT=false` di `.env`, lalu buat proyek lewat **Request** → **Jadikan Proyek**.

### 6. Menjalankan test

```powershell
npm test
```

Test membutuhkan MySQL berjalan. Semua data uji (client, proyek, folder proyek uji di `projects/<slug>`, file backup, laporan) dibersihkan otomatis setelah test selesai. Saat test, folder proyek selalu memakai `projects/` lokal agar folder Documents tidak terisi data uji.

---

## Mode Lokal vs OpenAI

| Aspek | Mode Lokal (tanpa `OPENAI_API_KEY`) | Mode OpenAI (`OPENAI_API_KEY` terisi, `AI_DEMO_MODE=false`) |
| --- | --- | --- |
| Customer support WhatsApp | Balasan berbasis aturan + klasifikasi intent (sapaan, proyek baru, bug, fitur, maintenance, pertanyaan) | Agen support dengan function calling (`create_project_request`, `get_project_summary`, dll.) |
| Build website | Generator template full-stack + skill lokal: `public/` (HTML/CSS/JS), `backend/server.js` (ESM), `database/schema.sql`, `tests/`, `Dockerfile`, `deploy/DEPLOYMENT.md`. 6 jenis aplikasi: `company_profile`, `savings_tracker`, `catalog_order`, `booking`, `portfolio_blog`, `dashboard_crud` (lihat bagian Skill Senior Developer Mode Lokal) | Agen developer menulis file lewat tool, menjalankan test, memperbaiki hingga lulus |
| Perbaikan bug (problem solving) | **Jujur belum bisa memperbaiki**: hanya memeriksa file + menjalankan test, lalu membuat laporan draft "Belum Diperbaiki Otomatis" | Menganalisis kode, mengedit file, menjalankan test, laporan final hanya jika lulus |
| Laporan | Selalu dibuat dari hasil nyata (test runner, aktivitas tool) | Sama |

Catatan penting:

- Balasan support dan hasil build **tidak pernah mengklaim pekerjaan yang tidak dilakukan**. Pada mode lokal, laporan bug_fix berstatus `draft`, permintaan bug tidak ditandai selesai, dan status proyek tidak diubah seolah sudah diperbaiki.
- Test runner proyek dijalankan di sandbox: hanya `node --test` di folder proyek, environment dibersihkan (hanya `PATH`, `SYSTEMROOT`, `TEMP`, `TMP`, `COMSPEC`, `NODE_ENV=test`), ada timeout, dan kredensial `.env` tidak diteruskan.
- `AI_DEMO_MODE=true` memaksa mode lokal walaupun API key tersedia.

### Skill Senior Developer Mode Lokal

Mode lokal kini menjalankan alur kerja bergaya senior developer berbasis aturan/template (tanpa biaya API):

1. **Perencanaan sebelum build** (`src/agents/localProjectPlanner.js`): membaca nama, deskripsi, dan kebutuhan proyek lalu menentukan jenis aplikasi, halaman/bagian, fitur utama, data/endpoint, kriteria penerimaan, dan checklist keamanan. Rencana dicatat di laporan proyek bagian **Rencana & Skill Lokal**.
2. **6 jenis template fungsional** (`localProjectBuilder.js`, `localSavingsBuilder.js`, `localVariantBuilders.js`):
   - `company_profile` - landing page profil bisnis + formulir kontak.
   - `savings_tracker` - aplikasi tabungan/penghitung uang harian (saldo otomatis, riwayat, localStorage).
   - `catalog_order` - katalog produk + formulir pesanan (nama, email, produk, jumlah, catatan).
   - `booking` - layanan + formulir reservasi (tanggal, jam, validasi tanggal masa lalu).
   - `portfolio_blog` - portofolio + tulis/hapus artikel lokal + formulir kontak.
   - `dashboard_crud` - dashboard data/tugas: tambah, ubah status, cari, filter, hapus (localStorage).
3. **Quality gate otomatis** (`src/agents/localQualityGate.js`) dijalankan sebelum file ditulis. Memeriksa: kelengkapan file wajib, pola XSS berisiko (`innerHTML`, `eval`, event inline, `javascript:` URL), secret/kredensial, guard path traversal backend, hardening backend (batas body, `nosniff`, `no-store`, validasi 422), aset eksternal/CDN, dasar aksesibilitas, dasar SEO, `package.json` ESM tanpa dependency, schema `utf8mb4` + InnoDB, dan ketersediaan test proyek. Jika ada cek gagal, build dihentikan dan error dicatat. Hasilnya masuk laporan bagian **Quality Gate Lokal** dan metadata laporan (`app_type`, `quality_gate`).
4. **Test nyata**: setelah quality gate lulus, file ditulis lewat tool, `node --test` dijalankan di sandbox, dan laporan akhir hanya final jika pengujian benar-benar lulus.

Batasan: mode lokal tetap berbasis aturan/template, belum bisa menalar bebas atau memperbaiki bug secara otomatis seperti LLM; untuk itu isi `OPENAI_API_KEY` (atau tambahkan provider kompatibel OpenAI di pengembangan berikutnya).

---

## Auto-build Proyek dari Chat & Dashboard Live

### Cara kerja auto-build

1. Client mengirim pesan permintaan proyek baru lewat WhatsApp (webhook) atau Simulator WA. Klasifikasi `new_project` dilakukan oleh agen support (mode lokal berbasis aturan, atau OpenAI lewat tool `create_project_request`).
2. Setelah permintaan tercatat di `project_requests`, `src/services/autoProjectService.js` otomatis:
   - memeriksa proyek aktif milik client (status `planning`, `in_progress`, `testing`, `review`); jika ada, permintaan **ditautkan ke proyek itu** dan tidak membuat proyek ganda;
   - jika tidak ada, membuat proyek (`createProject`, status `planning`, request ditautkan dan disetujui) lalu memulai build di background (`startProjectBuild`).
   - semua langkah dicatat di `ai_activity_logs` (`auto_create_project` / `auto_link_request`, agen `orchestrator`).
3. Balasan ke client langsung dikirim (tidak menunggu build): menyebut nomor request, nama proyek, dan bahwa build berjalan otomatis serta kabar akan dikirim setelah lulus pengujian.
4. Setelah build selesai/gagal, `developerAgent` mengirim notifikasi ke percakapan client (`sendProjectUpdate`): tautan pratinjau `/preview/<slug>/`, status pengujian, dan permintaan terkait ditandai `completed` bila sukses.
5. Respons `POST /api/simulator/whatsapp` menyertakan field `auto_project` (`created`, `linked_existing`, `build_started`, `project`, `reason`, `error`); `request` yang dikembalikan sudah memuat `project_id` terbaru.

Catatan:

- Hanya kategori `new_project` yang memicu auto-build. Kategori `bug`, `feature`, `maintenance`, `question` tetap dicatat dan ditautkan ke proyek terbaru non-cancelled milik client tanpa membuat proyek baru. Sapaan murni dan ucapan terima kasih/konfirmasi ("oke makasih", "terima kasih ya kak") tidak membuat request.
- Matikan fitur dengan `AUTO_BUILD_FROM_CHAT=false` di `.env` (default `true`).
- Build tetap mengikuti aturan yang sama: sandbox, test wajib lulus sebelum status `completed`, tanpa deployment otomatis ke production.

### Live refresh dashboard

- Selama tab dashboard terlihat (dan tidak ada modal/field yang sedang diedit), data diperbarui otomatis setiap ±3,5 detik pada halaman **Overview**, **Percakapan**, **Proyek**, **Request**, dan **Simulator**.
- Mode modal percakapan yang terbuka juga memuat pesan baru secara otomatis (selama kolom balasan admin belum diisi).
- Halaman **Simulator** memiliki panel **Bot WhatsApp** (status koneksi + QR login yang diperbarui otomatis, tombol Mulai/Restart/Logout) dan kartu **Pesan Masuk Terbaru** (`GET /api/messages?direction=inbound&limit=10`) yang menampilkan pesan terbaru dari simulator, Bot QR, maupun webhook WhatsApp beserta tombol **Buka Chat**.
- Panel **Hasil** simulator menampilkan proyek yang dibuat otomatis, status build yang diperbarui berkala, tombol **Buka Proyek** (detail proyek + laporan), dan **Buka Pratinjau** setelah build selesai.
- Animasi mengetik: saat pesan simulator dikirim, panel **Hasil** menampilkan gelembung client dan indikator titik-titik "Agen sedang mengetik", lalu balasan muncul dengan efek mesin ketik. Percakapan yang dibuka di dashboard juga mengetik balasan AI terbaru. Animasi otomatis nonaktif bila sistem/ browser memakai preferensi *reduced motion*.
- Panel **Bot WhatsApp** menampilkan **jam operasional bot** (_label jadwal, status sedang buka/tutup, jam WIB saat ini) yang ikut diperbarui berkala; saat di luar jam operasional, simulator menampilkan pemberitahuan bahwa pesan tersimpan tanpa balasan otomatis.

---

## WhatsApp: Bot QR (Scan QR) & Cloud API

Sistem mendukung tiga keadaan transport (urut prioritas):

1. **Cloud API Meta** — aktif bila `WHATSAPP_ACCESS_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` terisi (dan `WHATSAPP_DRY_RUN=false`).
2. **Bot QR / WhatsApp Web (Baileys)** — aktif bila `WHATSAPP_WEB_ENABLED=true` (atau tidak diisi dan Cloud API belum dikonfigurasi). Login dengan scan QR, tidak perlu kredensial Meta / URL publik.
3. **Dry-run** — bila tidak ada transport aktif; pesan keluar hanya disimpan (`queued`) dan tidak dikirim nyata.

### 1. Menyambungkan Bot QR (tanpa Meta)

```env
WHATSAPP_WEB_ENABLED=true
WHATSAPP_WEB_AUTH_DIR=auth_info_baileys   # folder sesi login (jangan di-commit; sudah di .gitignore)
WHATSAPP_WEB_RECONNECT_BASE_MS=3000       # jeda awal reconnect otomatis
```

Langkah:

1. Restart server (`npm start`). Bot QR otomatis mulai menghubungkan diri di background.
2. Buka dashboard → **Simulator WA**. Panel **Bot WhatsApp** menampilkan QR (diperbarui otomatis jika kedaluwarsa).
3. Di HP: **WhatsApp → Perangkat Tertaut → Tautkan Perangkat → scan QR**. Panel berubah menjadi **Bot QR terhubung** dan `GET /api/whatsapp/status` menunjukkan `transport: "whatsapp_web"`, `dry_run: false`.
4. Kirim pesan WhatsApp biasa dari nomor lain ke nomor bot. Alurnya sama dengan webhook: pesan disimpan → dibalas AI → request/proyek dicatat → `new_project` otomatis dibangun → notifikasi selesai dikirim balik ke chat.
5. Sesi tersimpan di `auth_info_baileys/`, jadi setelah restart server bot tersambung ulang otomatis tanpa scan ulang selama belum logout/terputus permanen.

Kontrol admin (header admin): `POST /api/whatsapp/web/start`, `POST /api/whatsapp/web/restart`, `POST /api/whatsapp/web/logout`, `GET /api/whatsapp/status`.

Catatan penting:

- Ini memakai protokol tidak resmi WhatsApp Web (library Baileys), bukan API resmi Meta. **Gunakan nomor khusus bot**, bukan nomor bisnis utama; ada risiko nomor diblokir/aturan WhatsApp. Untuk production sebaiknya gunakan Cloud API.
- Jika muncul `loggedOut`/`forbidden`/`multideviceMismatch`, sesi dihapus dan QR baru perlu di-scan (tombol **Mulai / Tampilkan QR** di panel).
- Pesan grup, broadcast, newsletter, dan riwayat lama diabaikan; hanya chat pribadi baru yang diproses.

### Jam operasional, efek mengetik & gaya balasan

```env
# Jam operasional bot (format HH:MM 24 jam, BOT_ACTIVE_END boleh 24:00)
BOT_TIMEZONE=Asia/Jakarta
BOT_OPERATING_HOURS_ENABLED=true
BOT_ACTIVE_START=20:00
BOT_ACTIVE_END=24:00

# Efek "sedang mengetik" sebelum balasan Bot QR dikirim
WHATSAPP_WEB_TYPING_ENABLED=true
WHATSAPP_WEB_TYPING_MS_PER_CHAR=35
WHATSAPP_WEB_TYPING_MIN_MS=1200
WHATSAPP_WEB_TYPING_MAX_MS=4500
```

Cara kerja:

- **Gate jam operasional** diperiksa di `processIncomingMessage` (berlaku untuk Bot QR, webhook Cloud API, dan simulator). Di luar jam operasional:
  - pesan masuk tetap disimpan di `messages` dan tercatat di `ai_activity_logs` (`process_message`, status `info`, alasan `outside_operating_hours`);
  - bot tidak membalas, tidak membuat permintaan, dan tidak memicu auto-build;
  - presence Bot QR diubah menjadi `unavailable` (dan kembali `available` otomatis saat jam buka lewat pengecekan tiap 60 detik).
- `GET /api/whatsapp/status` menyertakan `operating_hours` (`enabled`, `label`, `is_open`, `current_time`, `status_text`) dan `whatsapp_web.presence_available`. Overview dashboard memuat `system.bot_operating_hours`.
- **Efek mengetik WhatsApp**: sebelum mengirim balasan/notifikasi lewat Bot QR, bot mengirim presence `composing` ke JID tujuan, menunggu `panjang_teks × MS_PER_CHAR` yang dibatasi `MIN_MS`–`MAX_MS`, mengirim pesan, lalu `paused`. Notifikasi dan balasan admin yang dikirim lewat Bot QR juga memakai jeda ini.
- **Balasan lokal lebih profesional & kontekstual**: `src/agents/localReplyComposer.js` mengenali maksud pesan (pertanyaan biaya, durasi, pembayaran, status proyek, jam operasional, layanan, domain/hosting, SEO, keamanan, bug, fitur, maintenance, sapaan, terima kasih) dan menjawab sesuai konteks tanpa mengarang angka. Variasi kalimat dipilih berdasarkan riwayat balasan terakhir, lalu `polishReplyText` menghapus kata/kalimat berulang. Prompt OpenAI di `src/agents/prompts.js` juga memuat aturan yang sama.
- Test membuat jadwal operasional selalu nonaktif secara default (`NODE_ENV=test`) agar tidak bergantung pada jam nyata; logika jadwal diuji terpisah dengan waktu tetap di `tests/botReply.test.js`.

### 2. Cloud API (Meta)

#### Isi `.env`

```env
WHATSAPP_ACCESS_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_VERIFY_TOKEN=...        # samakan dengan webhook Meta
WHATSAPP_APP_SECRET=...          # opsional; jika diisi, signature x-hub-signature-256 diverifikasi
WHATSAPP_DRY_RUN=false           # true = paksa dry-run untuk semua transport
```

#### Webhook

- Callback URL: `https://<domain-publik>/api/webhooks/whatsapp` (set `APP_BASE_URL` sesuai domain)
- Verify token: nilai `WHATSAPP_VERIFY_TOKEN` di `.env`
- `GET /api/webhooks/whatsapp` menjawab `hub.challenge` bila token cocok (selain itu 403)
- `POST /api/webhooks/whatsapp` mengembalikan 200 cepat, menyimpan pesan masuk, lalu memproses balasan di background:
  - Pesan masuk disimpan (`messages`, status `received`)
  - Client/conversation dibuat otomatis bila belum ada
  - Permintaan proyek dicatat di `project_requests` (source `whatsapp`)
  - Balasan agen disimpan sebagai pesan keluar (`sender_type=ai`)
  - Status pengiriman Meta (`sent`/`delivered`/`read`/`failed`) memperbarui status pesan
  - Duplikat `wa_message_id` diabaikan
- Jika `WHATSAPP_APP_SECRET` diisi, POST tanpa signature valid ditolak 401.

### 3. Dry-run & Simulator

- Tanpa token/phone ID dan tanpa bot QR yang tertaut, sistem tidak mengirim apa pun ke WhatsApp. Pesan keluar disimpan dengan status `queued` dan ditandai dry-run di log.
- **Simulator WA** (`POST /api/simulator/whatsapp`, khusus admin) memproses pesan secara sinkron untuk mencoba alur support tanpa menunggu pesan asli. Jika bot QR/Cloud API aktif, balasan simulator juga dikirim nyata ke nomor tersebut.
- Admin dapat membalas manual percakapan lewat dashboard (tersimpan sebagai pesan `admin`; dikirim lewat transport yang aktif).

---

## GitHub

Isi `.env`:

```env
GITHUB_TOKEN=ghp_...
GITHUB_OWNER=nama-akun-atau-organisasi   # opsional; jika kosong diambil dari /user
GITHUB_DEFAULT_PRIVATE=true
GITHUB_DEFAULT_BRANCH=main
GITHUB_AUTO_PUSH=false                   # true = otomatis push setelah build sukses
```

- Publish manual: dashboard → detail proyek → **Publish GitHub**, atau `POST /api/projects/:id/github/push` body `{ repo_name, branch, message, private }`.
- File yang di-commit mengikuti folder proyek, tanpa `.env`, data runtime, `node_modules`, `.git`.
- Tanpa `GITHUB_TOKEN`, aksi publish ditolak dengan pesan jelas (HTTP 400) dan tidak ada klaim palsu.

---

## Alur Deployment Production (dengan persetujuan admin)

Sistem **tidak melakukan deployment otomatis** ke server production. Alur di dashboard / API:

1. **Siapkan Deployment** — `POST /api/projects/:id/deployment/prepare` membuat `Dockerfile`, `.dockerignore`, dan `deploy/DEPLOYMENT.md` di folder proyek (status `ready`). Build yang lulus test sudah otomatis menyiapkan file ini.
2. **Ajukan Persetujuan** — `POST /api/projects/:id/deployment/request-approval` (status `awaiting_approval`, laporan draft dibuat).
3. **Setujui Deployment** — `POST /api/projects/:id/deployment/approve` body `{ approved_by }` (status `approved`, laporan final, waktu & penyetuju dicatat).
4. Jalankan deployment di provider pilihan Anda menggunakan file yang disiapkan.
5. **Tandai Live** — `POST /api/projects/:id/deployment/complete` body `{ live_url, recorded_by }` (status `deployed`, URL production dicatat).

Prasyarat: proyek harus berstatus `completed`/`maintenance` (lulus pengujian) dan tidak sedang diproses di background.

---

## Maintenance, Backup & Laporan

- **Jenis tugas**: `health_check`, `error_check`, `database_check`, `api_check`, `performance_check`, `bug_fix`, `backup`, `full_check`.
- **Frekuensi**: `hourly`, `daily`, `weekly`, `monthly`, `manual`.
- Scheduler berjalan di server (`src/server.js`) dan menjalankan tugas yang `next_run_at`-nya jatuh tempo; setelah selesai, `next_run_at` dihitung ulang. Tugas `manual` tidak dijadwalkan otomatis.
- Setiap eksekusi membuat baris di `maintenance_logs` (dengan detail pemeriksaan) dan laporan final di `project_reports` (`report_type=maintenance`).
- **Backup** (`backup` atau `full_check` dengan `config.include_backup=true`): memakai `mysqldump` bila tersedia (`MYSQLDUMP_PATH` atau deteksi otomatis Laragon/XAMPP), fallback ke dump SQL JavaScript. File disimpan di folder `backups/` (atau `BACKUP_DIR`). Hanya `BACKUP_RETENTION` file backup terbaru yang disimpan (default 10); file lebih lama dihapus otomatis.
- `full_check` menjalankan health check HTTP ke `config.check_url` / `live_url` / `staging_url` / `<APP_BASE_URL>/preview/<slug>/`, performance check, database check, API check ke `<APP_BASE_URL>/api/health`, dan backup opsional. `health_check`/`api_check` memerlukan server benar-benar dapat dijangkau dari proses server.
- **Perlindungan SSRF**: URL `check_url`/`api_url` divalidasi sebelum dihubungi. Hanya `http/https` tanpa kredensial; alamat loopback/privat/link-local/metadata cloud (`127.0.0.1`, `10.x`, `172.16-31.x`, `192.168.x`, `169.254.169.254`, `::1`, dll.) dan hostname yang me-resolve ke IP tersebut ditolak; redirect tidak diikuti (`maxRedirects: 0`). Origin aplikasi sendiri (`APP_BASE_URL`) tetap diizinkan untuk health check internal.
- `bug_fix` dan `config.auto_fix=true` memerlukan `OPENAI_API_KEY`; tanpa itu pemeriksaan dilaporkan gagal/dilewati secara jujur.

Contoh config tugas: `{"max_response_ms": 2000, "include_backup": true, "auto_fix": false, "notify_client": false, "check_url": "", "api_url": "", "issue": ""}`.

---

## Arsitektur & Aturan Agen

- **Client Support Agent** (`src/agents/clientSupportAgent.js`): memahami kebutuhan dulu, mengklasifikasikan pesan, mencatat permintaan ke `project_requests` (tidak untuk sapaan murni/ucapan terima kasih), membalas dalam bahasa Indonesia, dan memicu auto-build untuk `new_project` lewat `autoProjectService`.
- **Developer Agent** (`src/agents/developerAgent.js`): build & fix di background (map `activeJobs`, satu proses per proyek), memakai tool dari `src/tools/projectTools.js`, selalu menjalankan verifikasi test final, membuat laporan, dan mengirim update ke client (dry-run bila WA belum aktif). Deployment production hanya disiapkan, tidak dijalankan.
- **Tool developer** (`CLIENT_TOOLS` / `CODING_TOOLS` di `src/agents/prompts.js`): list/baca/tulis/edit file, jalankan test, buat permintaan & laporan, siapkan deployment, publish GitHub (jika token ada).
- **Sandbox file**: semua path relatif divalidasi dan wajib berada di dalam folder proyek (`<PROJECTS_DIR>/<slug>/`, default `Documents/AI Web Developer Projects/<slug>/`); path absolut, `..`, `.git`, `node_modules`, symlink/junction ditolak.
- **Sandbox test runner**: hanya file test berpola `*.test.js` / `test*.js` / `test.js` di folder proyek (tanpa mengikuti symlink, maks. 50 file) yang dijalankan lewat daftar eksplisit `node --test`; timeout dibatasi `SANDBOX_COMMAND_TIMEOUT_MS` (default 30 detik); environment disaring (tanpa kredensial `.env`), `TEMP/TMP/HOME/USERPROFILE` diarahkan ke folder sementara per-run; dapat dinonaktifkan total dengan `SANDBOX_TEST_EXECUTION_ENABLED=false`. Catatan: ini bukan container/OS sandbox; untuk mengeksekusi kode proyek yang tidak tepercaya, tetap gunakan VM/container terpisah.
- **Persetujuan deployment**: production hanya boleh setelah admin menyetujui (lihat alur di atas).
- **Soft delete**: hapus client = status `inactive`; hapus proyek = status `cancelled` (data & file tetap tersimpan). Hapus percakapan/permintaan/tugas/laporan tersedia eksplisit di dashboard dengan konfirmasi.
- **Audit**: semua pemanggilan tool, build/fix, deployment, maintenance, webhook, dan pesan tercatat di `ai_activity_logs` (input/output JSON, status, durasi).
- **Preview publik**: `GET /preview/<slug>/` menyajikan folder `public` di dalam folder proyek (`Documents/AI Web Developer Projects/<slug>/public` secara default, atau sesuai `PROJECTS_DIR`); formulir kontak di website hasil generate mengirim ke `POST /api/preview/<slug>/contact` dan tercatat sebagai `project_request` kategori `question` sumber `website`.

---

## Penyimpanan File Proyek & Editor Admin

### Lokasi folder proyek

- Secara default semua folder proyek disimpan di **`Documents/AI Web Developer Projects/<slug>/`** di laptop ini (di komputer ini: `C:\Users\Hype AMD\Documents\AI Web Developer Projects`).
- Lokasi dapat diubah lewat `PROJECTS_DIR` di `.env` (path absolut atau relatif terhadap folder aplikasi). Jika dikosongkan, aplikasi otomatis memakai folder Documents user.
- Folder proyek lama yang sebelumnya berada di `ai-web-developer/projects/` tetap dapat dibaca karena path proyek dihitung dari `slug` di bawah `PROJECTS_DIR` (sudah dipindahkan ke Documents pada pemasangan fitur ini).
- **Nama folder proyek dibuat ringkas dan deskriptif** dari kata kunci penting permintaan client (bukan menyalin kalimat mentah client): sapaan, kata perintah seperti "buat/bikin/tolong", kata sambung, dan kata duplikat dibuang; slug dibatasi maksimal 5 kata / 40 karakter. Contoh: "Buat sebuah web pesanan yang ada waktu klien pesan..." → `web-pesanan-waktu-klien-pesan`; "tolong buat web yang bisa menghitung uang harian seperti tabung..." → `web-menghitung-uang-harian-tabung`. Jika slug sudah dipakai, otomatis diberi akhiran `-2`, `-3`, dst. Slug yang sama dipakai untuk folder proyek, URL pratinjau `/preview/<slug>/`, dan nama repository GitHub default.
- Folder dan file setiap proyek dapat dilihat lokasinya di dashboard: **Overview → Lingkungan Sistem → Lokasi Folder Proyek** dan di detail proyek bagian **File Proyek**.

### Pembuatan file otomatis

- Setiap kali proyek dibuat (dari chat/WhatsApp via auto-build, dari request, atau dari tombol **+ Tambah Proyek**), sistem langsung membuat folder proyek dan **file awal** di disk:
  - `public/index.html`
  - `public/styles.css`
  - `public/app.js`
  - `README.md`
- File awal langsung tercatat di `project_files` dan aktivitas `ensure_project_files` dicatat di `ai_activity_logs`. Pratinjau `/preview/<slug>/` sudah bisa dibuka sebelum build dijalankan.
- File awal **tidak pernah menimpa file yang sudah ada**. Saat build dijalankan, agen developer menimpa file awal dengan website lengkap; sebelum mulai bekerja agen juga memastikan file awal tersedia.
- Tombol **⟳ Pastikan File Ada** di detail proyek (`POST /api/projects/:id/files/ensure`) membuat ulang file awal yang hilang/terhapus tanpa mengubah file yang sudah diedit admin atau hasil build.

### Mengubah file oleh admin

- Di dashboard: buka **Proyek → Detail**, bagian **File Proyek**:
  - klik **Edit** pada salah satu file untuk memuat isinya ke editor kode;
  - klik **+ File Baru** untuk membuat file baru (termasuk di subfolder baru, mis. `public/halaman-baru.html`);
  - klik **Simpan File** untuk menulis perubahan langsung ke folder proyek di disk.
- Semua perubahan divalidasi agar tetap berada di dalam folder proyek (path absolut, `..`, `.git`, `node_modules` ditolak) dan tercatat di `ai_activity_logs` dengan agen `admin`, aksi `file_edit`.
- Penyimpanan ditolak (409) saat proyek sedang diproses build/perbaikan agar tidak bentrok dengan agen. Perubahan langsung terlihat di pratinjau publik (tanpa build ulang).

### Endpoint file proyek (admin)

| Method & path | Fungsi |
| --- | --- |
| `GET /api/projects/:id/files` | Daftar file proyek yang benar-benar ada di disk (ukuran, bahasa, status tercatat) + lokasi folder |
| `GET /api/projects/:id/files/content?path=public/index.html` | Membaca isi file untuk editor |
| `PUT /api/projects/:id/files` body `{ file_path, content }` | Membuat atau memperbarui isi file di folder proyek |
| `POST /api/projects/:id/files/ensure` | Memastikan file awal proyek ada (membuat yang hilang, tidak menimpa yang sudah ada) |

---

## Struktur Folder

```
ai-web-developer/
├── dashboard/                 # Dashboard admin statis (index.html, assets/app.js, assets/styles.css)
├── database/schema.sql        # 10 tabel + foreign key
├── projects/                  # Folder kerja tiap proyek client (projects/<slug>/) — dibuat saat proyek dibuat
├── backups/                   # File backup SQL
├── auth_info_baileys/         # (dibuat otomatis) sesi login Bot WhatsApp QR — gitignored
├── src/
│   ├── app.js                 # Express app (helmet, cors, rawBody, static /admin, preview, API, error handler)
│   ├── server.js              # Entry point: listen, start/stop scheduler, graceful shutdown
│   ├── config/                # env.js, database.js
│   ├── middleware/            # adminAuth.js, errorHandler.js, rateLimit.js, notFound.js
│   ├── routes/                # index, admin, whatsapp, preview, health
│   ├── controllers/           # health, client, conversation, project, projectRequest, maintenance, activity, whatsapp, preview, dashboard
│   ├── services/              # client, conversation, projectRequest, project, projectFile, report, dashboard,
│   │                          # activityLog, backup, scheduler, maintenance, whatsapp, whatsappWeb (bot QR/Baileys),
│   │                          # openai, github, deployment, autoProjectService (auto-create + start build dari chat)
│   ├── tools/projectTools.js  # Tool file & test runner (sandbox) + executor dengan audit log
│   ├── agents/                # prompts.js, localProjectBuilder.js, clientSupportAgent.js, developerAgent.js
│   ├── utils/                 # errors.js, helpers.js, outboundUrl.js (validasi URL/anti-SSRF)
│   └── scripts/               # setup-database.js, check-database.js
└── tests/                     # health, adminAuth, tools, whatsapp, whatsappWeb, agentFlow, autoBuildFlow,
                               # securityHardening, webhookFailClosed, webhookUnsignedOptIn (+ support/helpers.js)
```

> Catatan: pada pemakaian normal, folder proyek tidak lagi disimpan di `ai-web-developer/projects/`, melainkan di `Documents/AI Web Developer Projects/<slug>/` (atau sesuai `PROJECTS_DIR` di `.env`). Folder `projects/` di aplikasi hanya dipakai saat test.

---

## Ringkasan API

Publik:

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/` | Informasi service |
| GET | `/api/health` | Status service + database (output minimal: tanpa environment, uptime, latency, atau detail error) |
| GET/POST | `/api/webhooks/whatsapp` | Verifikasi & penerimaan webhook Meta (POST wajib signature `X-Hub-Signature-256`; tanpa `WHATSAPP_APP_SECRET` ditolak 503) |
| GET | `/preview/:slug/` | Pratinjau publik website proyek |
| POST | `/api/preview/:slug/contact` | Formulir kontak website (tercatat sebagai request `website`; dibatasi rate limit) |

Semua endpoint `/api/*` dikenai rate limit global; endpoint admin, webhook, dan formulir kontak memiliki limiter tambahan (respons `429` JSON `{ success:false, error:{ code:429, message } }`). Lihat tabel di bagian **Keamanan**.

Admin (wajib header `x-admin-key: <ADMIN_API_KEY>` atau `Authorization: Bearer <ADMIN_API_KEY>`):

| Area | Endpoint |
| --- | --- |
| Dashboard | `GET /api/dashboard/overview` |
| Clients | `GET/POST /api/clients`, `GET/PUT/PATCH/DELETE /api/clients/:id`, `GET /api/clients/:id/projects` |
| Percakapan | `GET/POST /api/conversations`, `GET/PUT/DELETE /api/conversations/:id`, `GET/POST /api/conversations/:id/messages`, `GET /api/messages` |
| Proyek | `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/:id`, `POST /api/projects/:id/build`, `POST /api/projects/:id/fix`, `GET/PUT /api/projects/:id/files`, `GET /api/projects/:id/files/content?path=...`, `POST /api/projects/:id/files/ensure`, `.../deployment/prepare|request-approval|approve|complete`, `POST /api/projects/:id/github/push` |
| Request | `GET/POST /api/project-requests`, `GET/PUT/DELETE /api/project-requests/:id`, `POST /api/project-requests/:id/create-project` |
| Maintenance | `GET/POST /api/maintenance/tasks`, `GET/PUT/DELETE /api/maintenance/tasks/:id`, `POST /api/maintenance/tasks/:id/run`, `GET /api/maintenance/upcoming`, `GET /api/maintenance/logs`, `GET /api/maintenance/logs/:id` |
| Laporan & audit | `GET /api/reports`, `GET /api/reports/:id`, `PUT/DELETE /api/reports/:id`, `GET /api/ai-activities`, `GET /api/ai-activities/:id`, `GET /api/project-files`, `GET /api/project-files/:id` |
| WhatsApp | `POST /api/simulator/whatsapp`, `GET /api/whatsapp/status`, `POST /api/whatsapp/web/start|restart|logout` |

Format respons sukses: `{ "success": true, "data": ..., "meta"?: ..., "message"?: ... }`; error: `{ "success": false, "error": { "code": 400, "message": "...", "details"?: ... } }`.

---

## Konfigurasi `.env`

Lihat `.env.example` untuk daftar lengkap. Variabel penting:

| Variabel | Keterangan |
| --- | --- |
| `ADMIN_API_KEY` | Wajib; kunci login dashboard & header admin |
| `HOST` | Alamat bind server: `127.0.0.1` (default, hanya lokal) atau `0.0.0.0` (terbuka ke LAN; wajib firewall/VPN/TLS) |
| `PORT` | Port HTTP server (default 3000) |
| `APP_BASE_URL` | Basis URL untuk preview dan maintenance HTTP check (mis. `http://localhost:3000` atau domain publik) |
| `CORS_ORIGIN` | Daftar origin eksplisit dipisah koma; kosong/`*` = same-origin saja (tanpa header CORS lintas origin) |
| `TRUST_PROXY` | `true` hanya bila di belakang reverse proxy tepercaya (HTTPS/Nginx) |
| `DB_*` | Koneksi MySQL (`DB_USER` disarankan user terbatas DML; `DB_ADMIN_USER`/`DB_ADMIN_PASSWORD` opsional khusus `db:setup`) |
| `PROJECTS_DIR` | Folder penyimpanan file proyek. Kosong = `Documents/AI Web Developer Projects` di komputer user; bisa diisi path absolut/relatif. Saat test selalu memakai `projects/` lokal |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_MAX_ITERATIONS`, `AI_DEMO_MODE` | Mode OpenAI / lokal |
| `AUTO_BUILD_FROM_CHAT` | `true` (default) = permintaan `new_project` dari chat otomatis dibuatkan proyek & dibangun di background; `false` = alur manual "Jadikan Proyek" |
| `WHATSAPP_*` | Cloud API (token, phone number ID, verify token, app secret, dry-run) — jalur resmi Meta. `WHATSAPP_APP_SECRET` wajib untuk webhook asli; `WHATSAPP_ALLOW_UNSIGNED_WEBHOOK=true` hanya untuk lokal/test (tidak berlaku di production) |
| `WHATSAPP_WEB_ENABLED`, `WHATSAPP_WEB_AUTH_DIR`, `WHATSAPP_WEB_RECONNECT_BASE_MS` | Bot QR WhatsApp Web/Baileys: aktif/nonaktif (kosong = otomatis aktif bila Cloud API kosong), folder sesi login, jeda reconnect |
| `WHATSAPP_WEB_TYPING_ENABLED`, `WHATSAPP_WEB_TYPING_MS_PER_CHAR`, `WHATSAPP_WEB_TYPING_MIN_MS`, `WHATSAPP_WEB_TYPING_MAX_MS` | Efek "sedang mengetik" Bot QR: aktif/nonaktif, ms per karakter, batas jeda minimum & maksimum |
| `BOT_TIMEZONE`, `BOT_OPERATING_HOURS_ENABLED`, `BOT_ACTIVE_START`, `BOT_ACTIVE_END` | Jam operasional bot: zona waktu IANA (default `Asia/Jakarta`), aktif/nonaktif gate, jam mulai/selesai format `HH:MM` 24 jam (`24:00` valid untuk jam selesai); default `20:00`-`24:00` |
| `GITHUB_*` | Token, owner, default private/branch, auto push |
| `SCHEDULER_ENABLED`, `SCHEDULER_INTERVAL_MS` | Scheduler maintenance |
| `BACKUP_DIR`, `MYSQLDUMP_PATH`, `BACKUP_RETENTION` | Lokasi backup, path mysqldump, jumlah file backup terbaru yang disimpan (default 10) |
| `SANDBOX_COMMAND_TIMEOUT_MS`, `SANDBOX_TEST_EXECUTION_ENABLED` | Timeout test runner proyek (default 30000 ms) dan sakelar eksekusi test proyek (default `true`; `false` = blokir) |
| `RATE_LIMIT_ENABLED`, `RATE_LIMIT_API_MAX`, `RATE_LIMIT_ADMIN_MAX`, `RATE_LIMIT_CONTACT_MAX`, `RATE_LIMIT_WEBHOOK_MAX` | Sakelar dan batas rate limit (default: API 1200/15 menit, admin gagal 20/15 menit, kontak 10/10 menit, webhook 120/menit) |

---

## Troubleshooting

- **`npm run db:setup` gagal konek** — pastikan MySQL berjalan dan `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD` di `.env` benar.
- **Build selesai tetapi status `on_hold`** — pengujian proyek tidak lulus; buka laporan proyek untuk melihat detail kegagalan.
- **Maintenance `health_check`/`api_check` gagal** — server belum berjalan di `APP_BASE_URL` atau URL tidak dapat dijangkau. `database_check` dan `backup` tetap dapat diuji tanpa server. Jika pesannya `URL tujuan ditolak`, URL memakai host privat/loopback/metadata atau bukan http/https; gunakan domain publik atau origin aplikasi sendiri.
- **Webhook WhatsApp dibalas 503** — `WHATSAPP_APP_SECRET` kosong (fail-closed). Isi app secret dari Meta App Dashboard, atau untuk lokal/test set `WHATSAPP_ALLOW_UNSIGNED_WEBHOOK=true` di `.env` lalu restart server. Webhook dengan signature salah/tanpa signature dibalas 401.
- **`npm run db:setup` gagal "Access denied"** — user runtime `aiwd_app` memang hanya punya hak DML. Jalankan dengan `DB_ADMIN_USER`/`DB_ADMIN_PASSWORD` (mis. `root`) atau user yang berhak DDL.
- **Backup memakai metode `javascript`** — `mysqldump` tidak ditemukan; isi `MYSQLDUMP_PATH` bila ingin memakai `mysqldump`.
- **Tidak ada balasan nyata ke WhatsApp** — cek `GET /api/whatsapp/status`. Jika `transport: "dry_run"`, belum ada transport aktif: buka **Simulator WA** lalu scan QR di panel **Bot WhatsApp** (pastikan `WHATSAPP_WEB_ENABLED=true`), atau isi kredensial Cloud API + `WHATSAPP_DRY_RUN=false`. Pesan tetap tersimpan dan terlihat di dashboard.
- **Bot tidak membalas padahal bot QR terhubung** — cek jam operasional di `GET /api/whatsapp/status` (`operating_hours.is_open`) atau panel **Bot WhatsApp** di dashboard. Di luar jam operasional (default 20.00–24.00 WIB) pesan memang hanya disimpan. Ubah `BOT_ACTIVE_START`/`BOT_ACTIVE_END`/`BOT_TIMEZONE` di `.env` lalu restart server, atau set `BOT_OPERATING_HOURS_ENABLED=false` untuk aktif 24 jam. Pastikan juga `ai_activity_logs` tidak mencatat `outside_operating_hours`.
- **Tidak ada indikator "sedang mengetik" di WhatsApp** — fitur ini hanya tersedia untuk transport Bot QR (bukan Cloud API), aktif bila `WHATSAPP_WEB_TYPING_ENABLED=true`, dan butuh koneksi WhatsApp Web yang terhubung.
- **QR Bot WhatsApp tidak muncul / gagal konek** — pastikan server punya akses internet ke WhatsApp, `WHATSAPP_WEB_ENABLED=true`, dan cek `last_error` di `GET /api/whatsapp/status` atau log server. Klik **Restart Bot** untuk meminta QR baru. Jika `needs_pairing: true` (mis. `loggedOut`), scan QR ulang.
- **Fix bug tidak mengubah file** — perilaku yang benar pada mode lokal; isi `OPENAI_API_KEY` untuk perbaikan otomatis, atau tangani manual.
- **Permintaan proyek baru tidak otomatis membuat proyek** — periksa `AUTO_BUILD_FROM_CHAT=true` di `.env` (setelah mengubah `.env`, restart server) dan pastikan pesan terdeteksi kategori `new_project` (misalnya menyebut "buat/bikin/membuat" + "website/aplikasi/toko online"). Jika client masih punya proyek aktif, permintaan sengaja ditautkan ke proyek itu. Cek juga `ai_activity_logs` aksi `auto_create_project`.
- **Dashboard tidak berubah otomatis** — pastikan tab browser sedang terlihat (live refresh berhenti sementara saat tab tidak aktif) dan tidak ada kolom input yang sedang fokus; tombol **⟳ Muat ulang** tetap tersedia.

---

## Keamanan

Sistem menerapkan hardening berlapis (Fase 1–4). Jangan pernah membagikan atau meng-commit `.env` dan folder `auth_info_baileys/` (sudah ada di `.gitignore`); keduanya berisi kredensial.

### Kontrol yang aktif

- **Database**: MySQL hanya listen di `127.0.0.1` (`bind-address=127.0.0.1` dan `mysqlx-bind-address=127.0.0.1` di `my.ini`). Aplikasi memakai user khusus `aiwd_app` dengan password acak 29 karakter dan hak **hanya** `SELECT, INSERT, UPDATE, DELETE` pada `ai_web_developer.*` (tanpa akses database lain, tanpa DDL/admin). Semua query aplikasi memakai prepared statement (`mysql2` `execute`).
- **Binding & CORS**: server default `HOST=127.0.0.1` (hanya lokal). `CORS_ORIGIN` kosong/`*` berarti tidak ada header CORS lintas origin (same-origin saja); wildcard tidak diizinkan. Backend tidak memakai cookie/sesi browser sehingga CSRF berbasis cookie tidak berlaku; kunci admin dikirim lewat header `x-admin-key`/`Authorization: Bearer` dan semua request yang mengubah data wajib lewat API (tanpa endpoint form publik selain kontak preview).
- **Header & CSP**: `helmet` mengaktifkan CSP (`default-src 'self'`, tanpa `upgrade-insecure-requests` di non-production), `X-Content-Type-Options: nosniff`, `X-Frame-Options`/`frame-ancestors` (anti-clickjacking), `Referrer-Policy`, `Cross-Origin-Resource-Policy`, tanpa `X-Powered-By`. Dashboard `/admin/` dikirim dengan `Cache-Control: no-store` dan `X-Robots-Tag: noindex, nofollow`; preview publik menyajikan file dengan `dotfiles: deny` dan validasi slug.
- **Rate limit** (`express-rate-limit`, header `RateLimit-*` standar, respons 429 JSON):

  | Limiter | Cakupan | Default |
  | --- | --- | --- |
  | Global API | semua `/api/*` | 1200 request / 15 menit / IP |
  | Auth admin | request admin yang **gagal** (key salah) | 20 kegagalan / 15 menit / IP |
  | Formulir kontak preview | `POST /api/preview/:slug/contact` | 10 / 10 menit / IP |
  | Webhook WhatsApp POST | `POST /api/webhooks/whatsapp` | 120 / menit / IP |

  Dapat diatur lewat `RATE_LIMIT_*` atau dimatikan dengan `RATE_LIMIT_ENABLED=false` (tidak disarankan).
- **Webhook WhatsApp fail-closed**: bila `WHATSAPP_APP_SECRET` terisi, `X-Hub-Signature-256` diverifikasi (HMAC-SHA256 atas body mentah, perbandingan timing-safe). Bila kosong, POST ditolak 503 dan tidak memproses payload (kecuali `WHATSAPP_ALLOW_UNSIGNED_WEBHOOK=true` khusus non-production). Error internal webhook hanya dicatat di log server; klien menerima pesan generik.
- **SSRF (maintenance HTTP/API check)**: URL wajib `http/https` tanpa kredensial; hostname di-resolve dan ditolak bila mengarah ke loopback/privat/link-local/metadata cloud/multicast/dokumentasi atau IPv4-mapped IPv6 privat; redirect tidak diikuti; origin `APP_BASE_URL` sendiri tetap diizinkan.
- **Eksekusi test proyek (`run_project_tests`)**: hanya file test di folder proyek (pola `*.test.js`, `test*.js`, `test.js`; tanpa symlink; maks. 50 file) yang dijalankan dengan daftar eksplisit `node --test`, `cwd` folder proyek, timeout `SANDBOX_COMMAND_TIMEOUT_MS` (30 detik), environment bersih tanpa kredensial, `HOME/TEMP/TMP/USERPROFILE` diarahkan ke folder sementara per-run. Dapat diblokir dengan `SANDBOX_TEST_EXECUTION_ENABLED=false`.
- **Least privilege & minimisasi informasi**: `/api/health` publik hanya mengembalikan `status`, `service`, `timestamp`, dan status koneksi database (tanpa environment, uptime, latency, atau pesan error). Pesan error global tidak membocorkan stack trace di production.
- **Backup**: `BACKUP_RETENTION` (default 10) menghapus file backup `.sql` lama otomatis. Akses folder `backups/` tetap dibatasi di level OS.
- **Audit otomatis**: perubahan kode/konfigurasi diverifikasi dengan `npm test` (98 test, termasuk `securityHardening.test.js`, `webhookFailClosed.test.js`, `webhookUnsignedOptIn.test.js`, `adminAuth.test.js`, `localSkill.test.js`) dan `npm audit --omit=dev`.

### Checklist sebelum production

- Ganti `ADMIN_API_KEY` dan `WHATSAPP_VERIFY_TOKEN` dengan nilai acak panjang; isi `WHATSAPP_APP_SECRET`; jangan aktifkan `WHATSAPP_ALLOW_UNSIGNED_WEBHOOK` di production.
- Jalankan di belakang HTTPS/reverse proxy tepercaya (`TRUST_PROXY=true`), set `CORS_ORIGIN` ke origin eksplisit bila dashboard dipisah domain, dan pertahankan `HOST=127.0.0.1` bila tidak perlu akses LAN.
- Jangan buka port MySQL (3306/33060) ke jaringan; tetap `bind-address=127.0.0.1`.
- Batasi izin NTFS folder `backups/`, `auth_info_baileys/`, dan file `.env` hanya untuk akun yang menjalankan server; simpan salinan backup terenkripsi di lokasi terpisah bila perlu.
- Bot QR memakai API tidak resmi WhatsApp Web; gunakan nomor khusus dan pahami risiko pembatasan akun. Untuk kebutuhan production, pilih WhatsApp Cloud API resmi.
- Eksekusi test proyek bukan container/OS sandbox. Untuk mengeksekusi kode proyek yang tidak sepenuhnya tepercaya, set `SANDBOX_TEST_EXECUTION_ENABLED=false` atau jalankan di VM/container terisolasi.

### Sisa risiko yang diketahui

- Dashboard dan API admin belum memakai sesi/cookie atau 2FA; autentikasi hanya kunci admin statis di header (cocok untuk lokal/satu admin, pertimbangkan SSO/2FA bila dibuka ke internet).
- `run_project_tests` menjalankan kode proyek di proses anak pada mesin yang sama tanpa container/OS sandbox; kode proyek tepercaya tetap bisa mengakses file yang diizinkan OS untuk akun server (environment disaring, tetapi bukan batas OS).
- Belum ada enkripsi at-rest untuk backup dan database lokal; lindungi dengan izin folder dan enkripsi disk/backup.
- Akses dari laptop kedua belum dikonfigurasi; bila nanti dibutuhkan, gunakan VPN/WireGuard atau reverse proxy HTTPS + firewall yang dibatasi subnet, jangan membuka `0.0.0.0` langsung tanpa TLS.
