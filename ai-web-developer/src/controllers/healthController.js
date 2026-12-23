import config from '../config/env.js';
import { pingDatabase } from '../config/database.js';

/**
 * Health check publik sengaja dibuat minimal: hanya status layanan, nama service,
 * waktu server, dan status koneksi database. Detail internal (error DB, environment,
 * uptime, latency) tidak dibocorkan ke publik.
 */
export async function getHealth(req, res) {
  let connected = false;

  try {
    await pingDatabase();
    connected = true;
  } catch (error) {
    console.error(`[health] Pemeriksaan database gagal: ${error.message}`);
  }

  const healthy = connected;

  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'ok' : 'degraded',
      service: config.appName,
      timestamp: new Date().toISOString(),
      database: { status: connected ? 'connected' : 'disconnected' },
    },
  });
}
