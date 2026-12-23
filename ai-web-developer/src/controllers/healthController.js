import config from '../config/env.js';
import { pingDatabase } from '../config/database.js';

export async function getHealth(req, res) {
  const startedAt = process.hrtime.bigint();
  let database;

  try {
    const responseTimeMs = await pingDatabase();
    database = {
      status: 'connected',
      responseTimeMs,
    };
  } catch (error) {
    console.error(`[health] Pemeriksaan database gagal: ${error.message}`);
    database = {
      status: 'disconnected',
      error: config.isProduction ? 'Koneksi database gagal.' : error.message,
    };
  }

  const healthy = database.status === 'connected';

  return res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'ok' : 'degraded',
      service: config.appName,
      environment: config.env,
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
      responseTimeMs: Number((Number(process.hrtime.bigint() - startedAt) / 1e6).toFixed(2)),
      database,
    },
  });
}
