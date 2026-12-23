import fs from 'node:fs';
import app from './app.js';
import config from './config/env.js';
import { closeDatabase, testDatabaseConnection } from './config/database.js';
import { startScheduler, stopScheduler } from './services/schedulerService.js';
import { isAiEnabled } from './services/openaiService.js';
import { startWhatsAppTransport, stopWhatsAppTransport } from './services/whatsappService.js';
import { getOperatingHoursStatus } from './services/operatingHoursService.js';

async function startServer() {
  try {
    const latencyMs = await testDatabaseConnection();
    console.log(
      `[database] Terhubung ke MySQL ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.name} (${latencyMs} ms).`,
    );
  } catch (error) {
    console.error(`[database] ${error.message}`);
    console.error('[database] Server tetap dijalankan. Periksa MySQL, lalu cek GET /api/health.');
  }

  // Pastikan folder penyimpanan proyek (default: Documents/AI Web Developer Projects) sudah tersedia.
  try {
    fs.mkdirSync(config.projectsDir, { recursive: true });
  } catch (error) {
    console.warn(`[projects] Gagal menyiapkan folder proyek "${config.projectsDir}": ${error.message}`);
  }

  const localOnly = ['127.0.0.1', '::1', 'localhost'].includes(config.host);
  const displayHost = localOnly ? 'localhost' : config.host;
  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[server] ${config.appName} berjalan di http://${displayHost}:${config.port} (${config.env}; ${localOnly ? 'hanya bisa diakses dari komputer ini' : `terbuka ke jaringan pada ${config.host}`}).`,
    );
    console.log(`[server] Health check : http://${displayHost}:${config.port}/api/health`);
    console.log(`[server] Dashboard    : http://${displayHost}:${config.port}/admin/`);
    console.log(
      `[server] Mode AI      : ${isAiEnabled() ? `OpenAI (${config.openai.model})` : 'lokal (OPENAI_API_KEY belum diisi; generator & balasan berbasis aturan)'}.`,
    );
    const whatsappLine = config.whatsapp.forceDryRun
      ? 'dry-run (WHATSAPP_DRY_RUN=true)'
      : config.whatsapp.cloudConfigured
        ? 'aktif (Cloud API)'
        : config.whatsappWeb.enabled
          ? 'aktif via Bot QR/WhatsApp Web (scan QR di Dashboard > Simulator WA bila belum tertaut)'
          : 'dry-run (token/phone ID belum diisi)';
    console.log(`[server] WhatsApp     : ${whatsappLine}.`);
    const hours = getOperatingHoursStatus();
    console.log(
      `[server] Jam operasi   : ${hours.label}${hours.enabled ? ` (${hours.is_open ? 'sedang buka' : 'sedang tutup; pesan masuk disimpan tanpa dibalas otomatis'})` : ' (jadwal nonaktif)'}.`,
    );
    console.log(`[server] Folder proyek: ${config.projectsDir}.`);
  console.log(`[server] GitHub       : ${config.github.enabled ? 'aktif' : 'nonaktif (GITHUB_TOKEN belum diisi)'}.`);

    if (config.whatsappWeb.enabled && !config.whatsapp.forceDryRun) {
      startWhatsAppTransport()
        .then(() => {
          console.log('[server] Bot QR       : proses koneksi dimulai; QR/status ada di Dashboard > Simulator WA.');
        })
        .catch((error) => {
          console.error(`[server] Bot QR gagal dimulai: ${error.message}`);
        });
    }
  });

  startScheduler();

  let isShuttingDown = false;

  server.on('error', async (error) => {
    console.error(`[server] Gagal menjalankan server: ${error.message}`);
    stopScheduler();
    await closeDatabase().catch(() => {});
    process.exit(1);
  });

  async function shutdown(signal) {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    console.log(`\n[server] Sinyal ${signal} diterima. Menutup server...`);
    stopScheduler();
    await stopWhatsAppTransport().catch((error) => {
      console.error(`[whatsapp-web] Gagal menghentikan bot QR: ${error.message}`);
    });

    const forceExitTimer = setTimeout(() => {
      console.error('[server] Penutupan terlalu lama, proses dihentikan paksa.');
      server.closeAllConnections?.();
      process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    server.close(async (error) => {
      clearTimeout(forceExitTimer);

      try {
        await closeDatabase();
      } catch (dbError) {
        console.error(`[database] Gagal menutup koneksi: ${dbError.message}`);
        error ??= dbError;
      }

      if (error) {
        console.error(`[server] Gagal menutup server dengan rapi: ${error.message}`);
        process.exit(1);
      }

      console.log('[server] Server dan koneksi database ditutup dengan rapi.');
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer();
