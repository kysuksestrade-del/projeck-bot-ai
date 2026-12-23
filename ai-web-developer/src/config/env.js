import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { isValidTimeZone, normalizeClock } from '../utils/operatingHours.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '../..');

// Muat .env dari root project, bukan dari folder kerja terminal.
dotenv.config({ path: path.join(rootDir, '.env'), quiet: true });

const SUPPORTED_ENVS = ['development', 'test', 'production'];

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Konfigurasi environment "${name}" wajib diisi di file .env.`);
  }
  return value;
}

function readInteger(name, defaultValue, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === '') return defaultValue;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Konfigurasi "${name}" harus berupa bilangan bulat positif.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Konfigurasi "${name}" harus di antara ${min} dan ${max}.`);
  }
  return value;
}

function readBoolean(name, defaultValue = false) {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(raw);
}

function readString(name, defaultValue = '') {
  return process.env[name]?.trim() || defaultValue;
}

function readCorsOrigins(raw) {
  // Default & wildcard "*" = same-origin saja (tidak ada header CORS lintas origin).
  if (!raw || raw.trim() === '' || raw.trim() === '*') return [];
  const origins = raw.split(',').map((origin) => origin.trim()).filter(Boolean);
  return origins.filter((origin) => {
    try {
      const parsed = new URL(origin);
      return ['http:', 'https:'].includes(parsed.protocol) && parsed.origin === origin;
    } catch {
      return false;
    }
  });
}

function readHost(name, defaultValue) {
  const value = readString(name, defaultValue);
  if (!/^[a-zA-Z0-9.:-]+$/.test(value) || value.length > 255) {
    throw new Error(`Konfigurasi "${name}" bukan alamat host yang valid (contoh: 127.0.0.1 atau 0.0.0.0).`);
  }
  return value;
}

function readUrl(name, defaultValue) {
  const raw = readString(name, defaultValue).replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protokol');
  } catch {
    throw new Error(`Konfigurasi "${name}" harus berupa URL http/https yang valid.`);
  }
  return raw;
}

function resolveFromRoot(value, fallback) {
  return path.isAbsolute(value) ? value : path.resolve(rootDir, value);
}

function readTimezone(name, defaultValue) {
  const value = readString(name, defaultValue);
  if (!isValidTimeZone(value)) {
    throw new Error(`Konfigurasi "${name}" bukan zona waktu IANA yang valid (contoh: Asia/Jakarta).`);
  }
  return value;
}

function readClockTime(name, defaultValue, { allowEndOfDay = false } = {}) {
  const raw = readString(name, defaultValue);
  const normalized = normalizeClock(raw, { allowEndOfDay });
  if (!normalized) {
    throw new Error(
      `Konfigurasi "${name}" harus berformat HH:MM 24 jam${allowEndOfDay ? ' (boleh 24:00)' : ''}; contoh 08:00.`,
    );
  }
  return normalized;
}

const nodeEnv = readString('NODE_ENV', 'development');
if (!SUPPORTED_ENVS.includes(nodeEnv)) {
  throw new Error(`NODE_ENV tidak valid: "${nodeEnv}". Gunakan salah satu dari: ${SUPPORTED_ENVS.join(', ')}.`);
}

const openaiApiKey = readString('OPENAI_API_KEY');
const aiDemoMode = readBoolean('AI_DEMO_MODE', false);
const whatsappAccessToken = readString('WHATSAPP_ACCESS_TOKEN');
const whatsappPhoneNumberId = readString('WHATSAPP_PHONE_NUMBER_ID');
const whatsappCloudConfigured = Boolean(whatsappAccessToken && whatsappPhoneNumberId);
const whatsappForceDryRun = readBoolean('WHATSAPP_DRY_RUN', false);
// Bot WhatsApp via WhatsApp Web (QR/Baileys): default aktif bila Cloud API belum dikonfigurasi
// (kecuali saat test agar tidak mencoba koneksi sungguhan).
const whatsappWebRaw = process.env.WHATSAPP_WEB_ENABLED?.trim().toLowerCase();
const whatsappWebEnabled =
  whatsappWebRaw !== undefined && whatsappWebRaw !== ''
    ? ['1', 'true', 'yes', 'on'].includes(whatsappWebRaw)
    : nodeEnv !== 'test' && !whatsappCloudConfigured;
const githubToken = readString('GITHUB_TOKEN');

/**
 * Folder penyimpanan file proyek.
 * - Di laptop/PC: default ke folder "AI Web Developer Projects" di dalam Documents user.
 * - Dapat diubah lewat PROJECTS_DIR di .env (absolut atau relatif terhadap root project).
 * - Saat test: selalu folder projects/ lokal agar tidak mengotori Documents.
 */
function readProjectsDir() {
  if (nodeEnv === 'test') return path.join(rootDir, 'projects');
  const raw = readString('PROJECTS_DIR');
  if (raw) return path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(rootDir, raw);
  return path.join(os.homedir(), 'Documents', 'AI Web Developer Projects');
}

const appBaseUrl = readUrl('APP_BASE_URL', 'http://localhost:3000');
const backupDirRaw = readString('BACKUP_DIR', 'backups');

const config = Object.freeze({
  rootDir,
  appName: readString('APP_NAME', 'AI Web Developer Agent'),
  env: nodeEnv,
  isProduction: nodeEnv === 'production',
  port: readInteger('PORT', 3000, { min: 1, max: 65535 }),
  // Default hanya bisa diakses dari komputer ini (localhost). Set HOST=0.0.0.0 hanya bila memang
  // ingin dibuka ke LAN (disarankan lewat VPN/TLS + firewall terbatas).
  host: readHost('HOST', '127.0.0.1'),
  trustProxy: readBoolean('TRUST_PROXY', false),
  appBaseUrl,
  adminApiKey: requireEnv('ADMIN_API_KEY'),
  corsOrigins: readCorsOrigins(process.env.CORS_ORIGIN),
  projectsDir: readProjectsDir(),
  dashboardDir: path.join(rootDir, 'dashboard'),
  db: Object.freeze({
    host: readString('DB_HOST', '127.0.0.1'),
    port: readInteger('DB_PORT', 3306, { min: 1, max: 65535 }),
    user: requireEnv('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    // Kredensial admin opsional khusus untuk `npm run db:setup` (butuh hak DDL).
    // Kosong = memakai DB_USER/DB_PASSWORD. Aplikasi runtime tetap memakai DB_USER (hanya DML).
    adminUser: readString('DB_ADMIN_USER'),
    adminPassword: process.env.DB_ADMIN_PASSWORD ?? '',
    name: requireEnv('DB_NAME'),
    connectionLimit: readInteger('DB_CONNECTION_LIMIT', 10, { min: 1, max: 100 }),
  }),
  openai: Object.freeze({
    apiKey: openaiApiKey,
    model: readString('OPENAI_MODEL', 'gpt-4o-mini'),
    maxIterations: readInteger('OPENAI_MAX_ITERATIONS', 12, { min: 2, max: 40 }),
    demoMode: aiDemoMode,
    enabled: Boolean(openaiApiKey) && !aiDemoMode,
  }),
  whatsapp: Object.freeze({
    accessToken: whatsappAccessToken,
    phoneNumberId: whatsappPhoneNumberId,
    verifyToken: requireEnv('WHATSAPP_VERIFY_TOKEN'),
    appSecret: readString('WHATSAPP_APP_SECRET'),
    // Webhook tanpa signature hanya diizinkan bila flag eksplisit ini true dan bukan production.
    allowUnsignedWebhook: nodeEnv !== 'production' && readBoolean('WHATSAPP_ALLOW_UNSIGNED_WEBHOOK', false),
    apiVersion: readString('WHATSAPP_API_VERSION', 'v21.0'),
    cloudConfigured: whatsappCloudConfigured,
    // true = paksa dry-run untuk semua transport (pesan tidak benar-benar dikirim).
    forceDryRun: whatsappForceDryRun,
    // Kompatibilitas: true bila Cloud API tidak siap atau dry-run dipaksa.
    dryRun: whatsappForceDryRun || !whatsappCloudConfigured,
  }),
  whatsappWeb: Object.freeze({
    // Transport alternatif tanpa Meta Cloud API: login dengan scan QR (WhatsApp Web/Baileys).
    enabled: whatsappWebEnabled,
    authDir: resolveFromRoot(
      readString('WHATSAPP_WEB_AUTH_DIR', 'auth_info_baileys'),
      path.join(rootDir, 'auth_info_baileys'),
    ),
    reconnectBaseMs: readInteger('WHATSAPP_WEB_RECONNECT_BASE_MS', 3000, { min: 500, max: 60000 }),
    typing: Object.freeze({
      // Indikator "sedang mengetik" di WhatsApp sebelum balasan otomatis dikirim.
      enabled: readBoolean('WHATSAPP_WEB_TYPING_ENABLED', true),
      msPerChar: readInteger('WHATSAPP_WEB_TYPING_MS_PER_CHAR', 35, { min: 1, max: 200 }),
      minMs: readInteger('WHATSAPP_WEB_TYPING_MIN_MS', 1200, { min: 0, max: 15000 }),
      maxMs: readInteger('WHATSAPP_WEB_TYPING_MAX_MS', 4500, { min: 0, max: 30000 }),
    }),
  }),
  bot: Object.freeze({
    timezone: readTimezone('BOT_TIMEZONE', 'Asia/Jakarta'),
    operatingHours: Object.freeze({
      // Di luar jam operasional bot tidak membalas otomatis dan tidak memulai proyek dari chat.
      // Default aktif pada 20:00–24:00 waktu lokal. Saat test selalu nonaktif agar hasil tidak
      // bergantung pada jam nyata (set TEST_BOT_OPERATING_HOURS=1 untuk menguji gate secara langsung).
      enabled: nodeEnv === 'test' && process.env.TEST_BOT_OPERATING_HOURS !== '1'
        ? false
        : readBoolean('BOT_OPERATING_HOURS_ENABLED', nodeEnv !== 'test'),
      start: readClockTime('BOT_ACTIVE_START', '20:00'),
      end: readClockTime('BOT_ACTIVE_END', '24:00', { allowEndOfDay: true }),
    }),
  }),
  github: Object.freeze({
    token: githubToken,
    owner: readString('GITHUB_OWNER'),
    defaultPrivate: readBoolean('GITHUB_DEFAULT_PRIVATE', true),
    defaultBranch: readString('GITHUB_DEFAULT_BRANCH', 'main'),
    autoPush: readBoolean('GITHUB_AUTO_PUSH', false),
    enabled: Boolean(githubToken),
  }),
  chat: Object.freeze({
    // Permintaan proyek baru dari chat/WhatsApp otomatis dibuatkan proyek dan langsung dibangun di background.
    autoBuildFromChat: readBoolean('AUTO_BUILD_FROM_CHAT', true),
  }),
  rateLimit: Object.freeze({
    enabled: readBoolean('RATE_LIMIT_ENABLED', true),
    api: Object.freeze({
      windowMs: readInteger('RATE_LIMIT_API_WINDOW_MS', 15 * 60 * 1000, { min: 1000, max: 24 * 60 * 60 * 1000 }),
      limit: readInteger('RATE_LIMIT_API_MAX', nodeEnv === 'test' ? 10000 : 1200, { min: 1, max: 1000000 }),
    }),
    adminAuth: Object.freeze({
      windowMs: readInteger('RATE_LIMIT_ADMIN_WINDOW_MS', 15 * 60 * 1000, { min: 1000, max: 24 * 60 * 60 * 1000 }),
      // Hanya request gagal (mis. key admin salah) yang dihitung.
      limit: readInteger('RATE_LIMIT_ADMIN_MAX', nodeEnv === 'test' ? 50 : 20, { min: 1, max: 1000000 }),
    }),
    contact: Object.freeze({
      windowMs: readInteger('RATE_LIMIT_CONTACT_WINDOW_MS', 10 * 60 * 1000, { min: 1000, max: 24 * 60 * 60 * 1000 }),
      limit: readInteger('RATE_LIMIT_CONTACT_MAX', nodeEnv === 'test' ? 1000 : 10, { min: 1, max: 1000000 }),
    }),
    webhook: Object.freeze({
      windowMs: readInteger('RATE_LIMIT_WEBHOOK_WINDOW_MS', 60 * 1000, { min: 1000, max: 60 * 60 * 1000 }),
      limit: readInteger('RATE_LIMIT_WEBHOOK_MAX', nodeEnv === 'test' ? 1000 : 120, { min: 1, max: 1000000 }),
    }),
  }),
  sandbox: Object.freeze({
    commandTimeoutMs: readInteger('SANDBOX_COMMAND_TIMEOUT_MS', 30000, { min: 1000, max: 300000 }),
    // false = blokir eksekusi file test proyek (node --test) untuk lingkungan yang tidak tepercaya.
    testExecutionEnabled: readBoolean('SANDBOX_TEST_EXECUTION_ENABLED', true),
  }),
  scheduler: Object.freeze({
    enabled: readBoolean('SCHEDULER_ENABLED', true),
    intervalMs: readInteger('SCHEDULER_INTERVAL_MS', 60000, { min: 5000, max: 3600000 }),
  }),
  backup: Object.freeze({
    dir: resolveFromRoot(backupDirRaw, path.join(rootDir, 'backups')),
    mysqlDumpPath: readString('MYSQLDUMP_PATH'),
    // Jumlah file backup .sql terbaru yang disimpan; selebihnya dihapus otomatis.
    retention: readInteger('BACKUP_RETENTION', 10, { min: 1, max: 100 }),
  }),
});

export default config;
