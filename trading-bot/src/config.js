/**
 * Konfigurasi dari environment + pembaca file .env lokal sederhana (tanpa dependency).
 * Nilai rahasia (token API) TIDAK pernah dicetak; hanya status " sudah diisi / belum ".
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseEnvContent(content) {
  const result = {};
  for (const rawLine of String(content).split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) result[key] = value;
  }
  return result;
}

/** Mengisi env dari file .env hanya untuk key yang belum ada di process.env. */
export function loadEnvFile({ filePath = path.join(PROJECT_ROOT, '.env'), targetEnv = process.env } = {}) {
  if (!fs.existsSync(filePath)) return { loaded: false, keys: [] };
  const parsed = parseEnvContent(fs.readFileSync(filePath, 'utf8'));
  const keys = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (targetEnv[key] === undefined || targetEnv[key] === '') {
      targetEnv[key] = value;
      keys.push(key);
    }
  }
  return { loaded: true, keys };
}

function numEnv(raw, fallback, { min = -Infinity, max = Infinity, minExclusive = false } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  if (minExclusive ? value <= min : value < min) return fallback;
  if (value > max) return fallback;
  return value;
}

export function getConfig(env = process.env) {
  return {
    initialBalance: numEnv(env.INITIAL_BALANCE, 10_000, { min: 0, minExclusive: true }),
    riskPerTradePct: numEnv(env.RISK_PER_TRADE_PCT, 1, { min: 0, max: 100, minExclusive: true }),
    atrStopMultiple: numEnv(env.ATR_STOP_MULTIPLE, 2, { min: 0, max: 20, minExclusive: true }),
    takeProfitRR: numEnv(env.TAKE_PROFIT_RR, 2, { min: 0, max: 20, minExclusive: true }),
    feeRate: numEnv(env.FEE_RATE, 0.0002, { min: 0, max: 0.1 }),
    slippageRate: numEnv(env.SLIPPAGE_RATE, 0.0002, { min: 0, max: 0.1 }),
    mt5BridgeUrl: String(env.MT5_BRIDGE_URL || 'http://127.0.0.1:8787').trim(),
    mt5BridgeToken: String(env.MT5_BRIDGE_TOKEN || ''),
    liveTradingEnabled: String(env.LIVE_TRADING_ENABLED || '').trim().toLowerCase() === 'true',
  };
}

/** Ringkasan aman untuk ditampilkan/di-log (tanpa token). */
export function describeConfig(config) {
  return {
    initialBalance: config.initialBalance,
    riskPerTradePct: config.riskPerTradePct,
    atrStopMultiple: config.atrStopMultiple,
    takeProfitRR: config.takeProfitRR,
    feeRate: config.feeRate,
    slippageRate: config.slippageRate,
    mt5BridgeUrl: config.mt5BridgeUrl,
    mt5BridgeTokenConfigured: Boolean(config.mt5BridgeToken),
    liveTradingEnabled: config.liveTradingEnabled,
  };
}
