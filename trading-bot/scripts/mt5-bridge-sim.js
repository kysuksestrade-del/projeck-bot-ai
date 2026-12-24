/**
 * Jalankan simulator bridge MT5 lokal (TIDAK terhubung ke broker).
 * Pemakaian: node scripts/mt5-bridge-sim.js
 * Wajib set MT5_BRIDGE_TOKEN di environment atau file .env (jangan pakai token asli broker).
 */

import { getConfig, loadEnvFile } from '../src/config.js';
import { createBridgeSimServer } from '../src/mt5BridgeSim.js';

loadEnvFile();
const config = getConfig();
if (!config.mt5BridgeToken) {
  console.error('MT5_BRIDGE_TOKEN belum diisi di environment/.env. Simulator tidak dijalankan.');
  process.exit(1);
}

const port = Number(process.env.BRIDGE_SIM_PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('BRIDGE_SIM_PORT tidak valid.');
  process.exit(1);
}

const server = createBridgeSimServer({ token: config.mt5BridgeToken });
server.listen(port, '127.0.0.1', () => {
  console.log(`Simulator bridge MT5 lokal aktif di http://127.0.0.1:${port} (dry-run, bukan broker asli).`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
