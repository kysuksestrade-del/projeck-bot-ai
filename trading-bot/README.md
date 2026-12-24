# Trading Bot (Multi-Strategi + Momentum Multi-Timeframe)

Bot analisis, backtest, dan **paper trading** pasar (default: forex/komoditas, tapi bisa dipakai untuk data candle apa pun) dengan **8 strategi**, **momentum multi-timeframe**, manajemen risiko, dan jalur **bridge MT5 lokal opsional**. Dibuat dengan Node.js murni (>= 20), **tanpa dependency eksternal**, dan **default-nya tidak pernah mengirim order ke broker**.

> **Peringatan risiko:** bot ini alat bantu analisis/backtest, **bukan jaminan profit**. Hasil pada data sintetis hanya untuk latihan. Selalu uji di paper trading/akun demo dulu, gunakan modal yang siap rugi, dan jangan pernah membagikan API key/broker token ke chat atau commit git.

## Fitur

- **8 strategi** (`src/strategies.js`):
  | ID | Nama | Ide dasar |
  | --- | --- | --- |
  | `ema_crossover` | EMA Crossover + Trend Filter | Cross EMA cepat/lambat searah tren, filter momentum |
  | `rsi_reversal` | RSI Reversal | Entry saat RSI keluar dari oversold/overbought |
  | `macd_momentum` | MACD Momentum Cross | Cross histogram MACD + filter momentum |
  | `bollinger_breakout` | Bollinger Band Breakout | Breakout band atas/bawah dikonfirmasi momentum |
  | `stochastic_cross` | Stochastic Oversold/Overbought Cross | Cross %K/%D di area ekstrem searah tren (EMA 50) |
  | `momentum_roc` | Rate of Change Momentum | ROC menembus ambang + konfirmasi RSI |
  | `multi_momentum` | Multi-Timeframe Momentum | Gabungan skor momentum 15m/1h/4h |
  | `ensemble_vote` | Ensemble Multi-Strategi | Voting beberapa strategi; entry jika cukup banyak sepakat |
- **Momentum multi-timeframe** (`src/momentum.js`, `src/resample.js`): candle di-resample otomatis ke timeframe lebih tinggi, lalu RSI, ROC, MACD histogram, Stochastic, dan ADX digabung menjadi skor -100..100 per timeframe dan skor gabungan berbobot. Hanya bar yang sudah selesai yang dipakai (tanpa lookahead).
- **Backtest event-driven** (`src/backtest.js`): sinyal dievaluasi di close bar, dieksekusi di open bar berikutnya + slippage, SL/TP berbasis ATR dicek dengan high/low (SL diprioritaskan bila keduanya tersentuh dalam satu bar), fee dua sisi, ukuran posisi berbasis risiko per trade dan batas maksimum posisi, penutupan paksa di akhir data.
- **Paper trading persisten** (`src/paperAccount.js`): akun paper disimpan di `data/paper-account.json` (diabaikan git), replay bertahap per window, trade yang sudah final tidak dihitung ganda.
- **Bridge MT5 lokal opsional** (`src/mt5Bridge.js`, `src/mt5BridgeSim.js`): hanya mengizinkan host lokal, autentikasi Bearer token, order live **diblokir** kecuali `LIVE_TRADING_ENABLED=true` dan flag `--execute`. Simulator lokal tidak pernah meneruskan order ke broker.
- **Keamanan**: token hanya di `.env`/environment (di `.gitignore`), tidak pernah dicetak ke output/error/test; URL bridge wajib `127.0.0.1`/`localhost`/`::1`; validasi input simbol/volume/order.

## Struktur

```
trading-bot/
  src/
    indicators.js      SMA, EMA, RSI, MACD, Bollinger, ATR, Stochastic, ROC, ADX
    resample.js        Resampling candle ke timeframe lebih tinggi (bucket UTC)
    momentum.js        Skor momentum per timeframe & gabungan multi-timeframe
    strategies.js      8 strategi (registry)
    risk.js            Ukuran posisi & bracket SL/TP
    backtest.js        Engine backtest event-driven
    scanner.js         Sinyal pada candle terakhir (untuk scan/live)
    dataCore.js        Inti data murni (validasi candle, generator sintetis, CSV) untuk CLI & WebView
    marketFeed.js      Mapping simbol/provider + parser Yahoo Finance & Twelve Data (murni, tanpa jaringan)
    data.js            Wrapper Node untuk baca file + re-export dataCore
    paperCore.js       Inti akun paper murni (buat akun, replay bertahap) untuk CLI & WebView
    paperAccount.js    Akun paper persisten (wrapper file) + re-export paperCore
    config.js          Pembaca .env & konfigurasi (tanpa membocorkan token)
    mt5Bridge.js       Klien HTTP bridge MT5 (guard lokal + live)
    mt5BridgeSim.js    Simulator bridge lokal (dry-run)
    cli.js             CLI: strategies, demo, backtest, scan, paper, live
  scripts/
    mt5-bridge-sim.js  Server simulator bridge lokal
    build-web.mjs      Bundler engine JS murni -> core.bundle.js untuk WebView
    make-icon.mjs      Generator ikon PNG launcher Android (tanpa dependency)
    build-apk.ps1      Build APK debug manual (aapt2, javac, d8, zipalign, apksigner)
  android/             Proyek WebView Android (data pasar real-time via HTTPS, tanpa order live)
  tests/               65 test (node:test)
  .env.example         Contoh konfigurasi (tanpa token asli)
```

## Mulai cepat

```bash
cd trading-bot
npm test                              # 65 test
node src/cli.js demo --strategy all   # backtest semua strategi pada data sintetis
node src/cli.js strategies            # daftar strategi & parameter default
node src/cli.js scan --synthetic      # sinyal terakhir semua strategi
node src/cli.js paper --synthetic     # paper trading replay (state di data/paper-account.json)
```

Atau lewat npm script: `npm start`, `npm run demo`, `npm run scan`, `npm run paper`, `npm run bridge:sim`.

## APK Android (data pasar real-time, tanpa order live)

Proyek Android ada di `android/` (WebView + engine JavaScript yang sama, dibundel ke `core.bundle.js`). APK meminta izin **INTERNET** hanya untuk mengambil data pasar via HTTPS lewat bridge native (`MainActivity`), dan **tidak bisa mengirim order** ke broker. Isinya:

- **Data**: sumber **Real-time (default)** untuk Forex (9 pasangan: EUR/USD, GBP/USD, USD/JPY, AUD/USD, USD/CAD, USD/CHF, NZD/USD, EUR/JPY, EUR/GBP) dan Komoditas (Emas, Perak, Minyak WTI), plus sumber **Sintetis (demo)** dan **Impor CSV/JSON**.
  - Provider **Yahoo Finance** (default, tanpa API key): endpoint publik tidak resmi, data bisa delay; Emas/Perak/WTI memakai futures (`GC=F`, `SI=F`, `CL=F`). Timeframe 30m diambil dari 15m dan 4h dari 1h lalu di-resample.
  - Provider **Twelve Data** (opsional, butuh API key milik Anda): API key disimpan lokal di perangkat (`localStorage` terpisah dari preferensi), tidak ditulis ke log, dan hanya dikirim ke Twelve Data saat mengambil data. Akun demo `demo` hanya terbatas untuk EUR/USD.
  - Hanya candle yang sudah close yang dipakai untuk backtest/sinyal/paper; harga terakhir indikatif ditampilkan terpisah. Auto-refresh ±60 detik saat aplikasi aktif (mundur bila gagal).
  - Pilihan provider/simbol/timeframe harus sesuai dengan "Timeframe dasar" saat menjalankan backtest/scan/paper; data bisa di-refresh kapan saja. Semua request lewat allowlist provider/simbol/interval di Java (HTTPS saja, tanpa redirect, timeout, batas ukuran respons).
- **Backtest** 8 strategi pada data real-time/sintetis/impor + kurva ekuitas & daftar trade.
- **Sinyal**: scan candle close terakhir semua strategi + momentum multi-timeframe.
- **Paper**: replay persisten di penyimpanan perangkat (`localStorage`), trade final tidak dihitung ganda, posisi provisional ditandai. Pada data real-time, setiap replay hanya memproses candle close baru setelah candle terakhir akun; ganti provider/simbol/timeframe wajib Reset Akun. API Android `minSdk 24`, `targetSdk 35`.

Build APK debug (butuh Android SDK + JDK; di mesin ini sudah terpasang):

```powershell
cd trading-bot
npm run build:apk
# Output: dist\TradingBot-debug.apk (di-ignore git; build ulang kapan saja)
```

Script `scripts/build-apk.ps1` menjalankan `scripts/build-web.mjs`, `scripts/make-icon.mjs`, `aapt2`, `javac`, `d8`, `zipalign`, dan `apksigner` (debug keystore lokal di `android/.debug.keystore`, di-ignore git). Untuk membangun hanya bundle web: `npm run build:web`.

Install ke HP:

1. Transfer `dist\TradingBot-debug.apk` ke HP (kabel/kirim file), lalu buka dan izinkan "install unknown apps" untuk aplikasi file manager.
2. Atau lewat USB debugging: `adb install -r dist\TradingBot-debug.apk`.

Format impor di HP sama seperti CSV di atas. JSON memakai `time` dalam milidetik epoch (`[{"time":1736121600000,"open":...,"high":...,"low":...,"close":...,"volume":...}]` atau `{ "candles": [...] }`). Keterbatasan APK: data real-time bergantung pada koneksi internet HP dan ketersediaan/rate limit provider pihak ketiga (bisa delay, tidak lengkap, atau gagal); endpoint Yahoo tidak resmi sehingga bisa berubah; tidak ada order live dari APK (untuk live gunakan CLI di PC + bridge MT5); batas data sintetis akun paper 3000 bar. Data real-time dan hasil backtest bukan jaminan profit. Tekan **Reset Akun** dua kali untuk menghapus akun paper di perangkat.

## Memakai data nyata (CSV/JSON, CLI)

Format CSV (pemisah koma atau titik koma), header wajib `time/date/datetime/timestamp, open, high, low, close` dan `volume` opsional. Waktu bisa ISO-8601 atau epoch detik/milidetik. Data harus terurut naik.

```csv
time,open,high,low,close,volume
2025-01-01T00:00:00Z,1.1000,1.1025,1.0980,1.1010,1200
```

```bash
node src/cli.js backtest --file data/EURUSD_M15.csv --strategy multi_momentum --timeframe 15
node src/cli.js backtest --file data/EURUSD_M15.csv --strategy ensemble_vote --params '{"minVotes":3}' --trades
node src/cli.js scan --file data/EURUSD_M15.csv --strategy all --timeframe 15
node src/cli.js paper --file data/EURUSD_M15.csv --strategy multi_momentum --window 200 --timeframe 15
```

Opsi umum: `--balance`, `--risk` (% per trade), `--atr-mult`, `--rr` (take profit dalam R), `--fee`, `--slippage`, `--json`. Timeframe dasar (`--timeframe` dalam menit, default 15) dipakai untuk resampling momentum ke 4x dan 16x-nya. JSON juga didukung: `[{"time":...,"open":...,"high":...,"low":...,"close":...,"volume":...}]` atau `{ "candles": [...] }`.

## Konfigurasi `.env` (opsional)

Salin `.env.example` menjadi `.env` lalu isi sesuai kebutuhan. Semua nilai punya default aman; **jangan pakai token broker asli untuk simulator**.

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `INITIAL_BALANCE` | `10000` | Saldo awal backtest/paper |
| `RISK_PER_TRADE_PCT` | `1` | Risiko per trade (%) |
| `ATR_STOP_MULTIPLE` | `2` | Jarak SL = ATR x nilai ini |
| `TAKE_PROFIT_RR` | `2` | TP = jarak SL x nilai ini (R multiple) |
| `FEE_RATE` | `0.0002` | Fee per sisi (proporsi notional) |
| `SLIPPAGE_RATE` | `0.0002` | Slippage per eksekusi |
| `MT5_BRIDGE_URL` | `http://127.0.0.1:8787` | Hanya host lokal yang diizinkan |
| `MT5_BRIDGE_TOKEN` | kosong | Wajib untuk bridge/live; **rahasia**, jangan di-commit |
| `LIVE_TRADING_ENABLED` | `false` | Harus `true` agar order live boleh dikirim |

## Bridge MT5 & mode live (opsional, default terkunci)

Repo ini **tidak** membawa Expert Advisor MQL5 yang sudah teruji. Yang tersedia adalah klien bridge + simulator lokal untuk menguji alur. Untuk broker nyata, Anda perlu menjalankan bridge lokal sendiri (mis. EA/socket bridge di terminal MT5) yang mengikuti kontrak HTTP:

- `GET /health` → `{ "status": "ok" }` (tanpa token)
- `GET /candles?symbol=EURUSD&timeframe=M15&count=500` → `{ "candles": [{ "time": <ms>, "open", "high", "low", "close", "volume" }] }`
- `GET /account` → info akun
- `POST /orders` body `{ symbol, side: "buy"|"sell", volume, sl?, tp?, comment?, magic? }` → `{ ok, orderId, ... }`
- Semua endpoint kecuali `/health` wajib header `Authorization: Bearer <MT5_BRIDGE_TOKEN>`.

Uji dengan simulator lokal (dry-run, tidak meneruskan order ke mana pun):

```powershell
$env:MT5_BRIDGE_TOKEN = "token-simulator-lokal-anda"
$env:BRIDGE_SIM_PORT = "8787"
node scripts/mt5-bridge-sim.js
# terminal lain:
$env:MT5_BRIDGE_TOKEN = "token-simulator-lokal-anda"
$env:MT5_BRIDGE_URL = "http://127.0.0.1:8787"
node src/cli.js live --symbol EURUSD --timeframe M15 --count 600 --strategy multi_momentum
node src/cli.js live --symbol EURUSD --timeframe M15 --count 600 --strategy macd_momentum --execute
# order hanya terkirim bila LIVE_TRADING_ENABLED=true
```

Pada mode live, order memakai bracket SL/TP dari ATR & RR pada harga close terakhir. Untuk broker nyata: jalankan bridge Anda di `127.0.0.1`, isi `MT5_BRIDGE_TOKEN` kuat dan unik, matikan izin withdrawal pada akun/API broker, mulai dari akun demo, dan set `LIVE_TRADING_ENABLED=true` hanya setelah yakin. Bot tetap hanya memproses sinyal saat CLI dijalankan (bukan proses otomatis 24 jam).

## Asumsi & batasan

- Backtest memakai satu posisi pada satu waktu; belum ada trailing stop, partial take profit, averaging, atau multi-posisi.
- Harga eksekusi = open bar berikutnya dengan slippage; SL dicek sebelum TP bila keduanya tersentuh di bar yang sama (konservatif).
- Data sintetis deterministik hanya untuk demo/test; hasilnya **tidak mencerminkan performa pasar nyata**. Data real-time dari provider pihak ketiga bisa delay/terkena rate limit dan bukan data resmi bursa; hasil backtest di data nyata juga bukan indikator performa masa depan.
- APK hanya untuk analisis/paper; tidak ada order live yang dikirim dari HP. Jangan pernah membagikan API key Twelve Data atau menyimpannya di repositori.
- Strategi memakai indikator klasik; parameter default tidak dioptimasi. Lakukan walk-forward/uji demo sebelum mempertimbangkan uang asli.
- Mode `live` belum memiliki kill-switch harian/limit loss otomatis di sisi bot; gunakan batas risiko di akun broker dan pengawasan manual.
- Tidak ada jaminan keamanan absolut: keamanan bridge bergantung pada implementasi bridge Anda, kerahasiaan token, dan isolasi jaringan lokal.

## Test

```bash
npm test
```

Mencakup: indikator, resampling & momentum tanpa lookahead, 8 strategi (entry buy/sell, kausalitas sinyal), risiko & bracket, backtest (akuntansi trade, fee, determinisme, no lookahead), scanner (termasuk `scanAllStrategies`), data/CSV/konfigurasi, paper account persisten, guard bridge MT5 + simulator, CLI end-to-end (termasuk live ke simulator), bundle WebView (API sama dengan modul Node), feed data pasar (parser Yahoo/Twelve Data dengan fixture, resample 30m/4h, pembuangan candle berjalan, error tanpa membocorkan API key), dan kelengkapan proyek APK Android (manifest hanya izin INTERNET, bridge native ber-allowlist, aset lokal tanpa URL/fetch jaringan).
