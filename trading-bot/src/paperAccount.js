/**
 * Paper trading replay yang persisten.
 * Akun paper menyimpan riwayat candle yang sudah diproses dan pengaturan strategi.
 * Setiap replay menjalankan ulang backtest atas seluruh riwayat (deterministik, causal),
 * lalu mencatat trade baru yang sudah final (exitReason != 'end_of_data') ke akun.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { runBacktest } from './backtest.js';
import { validateCandles } from './data.js';

export const PAPER_ACCOUNT_VERSION = 1;

export const DEFAULT_PAPER_SETTINGS = Object.freeze({
  initialBalance: 10_000,
  riskPerTradePct: 1,
  maxPositionPct: 100,
  atrPeriod: 14,
  atrStopMultiple: 2,
  takeProfitRR: 2,
  feeRate: 0.0002,
  slippageRate: 0.0002,
  baseTimeframeMinutes: 15,
  momentumTimeframes: null,
  minConfidence: 0,
  cooldownBars: 2,
});

export function createPaperAccount({ strategyId = 'multi_momentum', strategyParams = {}, settings = {} }) {
  return {
    version: PAPER_ACCOUNT_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: null,
    lastRunAt: null,
    strategyId,
    strategyParams: { ...(strategyParams || {}) },
    settings: { ...DEFAULT_PAPER_SETTINGS, ...(settings || {}) },
    candles: [],
    finalizedTradeCount: 0,
    trades: [],
    lastCandleTime: null,
    metrics: null,
    provisional: false,
    provisionalTrade: null,
  };
}

export function replayPaperAccount({ account, newCandles = [], minBars = 60 }) {
  if (!account || account.version !== PAPER_ACCOUNT_VERSION) {
    throw new Error('Akun paper tidak valid atau versinya tidak didukung.');
  }
  const next = structuredClone(account);
  const incoming = Array.isArray(newCandles) ? newCandles : [];
  const lastExisting = next.lastCandleTime;

  if (incoming.length) {
    validateCandles(incoming, { minBars: 1 });
    if (lastExisting !== null && incoming[0].time <= lastExisting) {
      throw new Error('Candle baru harus memiliki waktu setelah candle terakhir akun paper.');
    }
    for (let i = 1; i < incoming.length; i += 1) {
      if (incoming[i].time <= incoming[i - 1].time) {
        throw new Error('Candle baru harus terurut naik dan unik.');
      }
    }
    next.candles.push(...incoming);
    next.lastCandleTime = incoming[incoming.length - 1].time;
  }

  next.updatedAt = new Date().toISOString();
  const appended = incoming.length;
  if (next.candles.length < minBars) {
    return { account: next, ready: false, appended, newTrades: [], result: null };
  }

  const result = runBacktest({
    candles: next.candles,
    strategyId: next.strategyId,
    strategyParams: next.strategyParams,
    ...next.settings,
  });

  const finalized = result.trades.filter((trade) => trade.exitReason !== 'end_of_data');
  const newTrades = finalized.slice(next.finalizedTradeCount);
  const provisionalTrade = result.trades.find((trade) => trade.exitReason === 'end_of_data') || null;

  next.finalizedTradeCount = finalized.length;
  next.trades = finalized;
  next.metrics = result.metrics;
  next.provisional = Boolean(provisionalTrade);
  next.provisionalTrade = provisionalTrade;
  next.lastRunAt = next.updatedAt;

  return { account: next, ready: true, appended, newTrades, result };
}

export async function loadPaperAccount(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== PAPER_ACCOUNT_VERSION) {
      throw new Error(`File akun paper ${filePath} tidak dikenali versinya.`);
    }
    return parsed;
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) throw new Error(`File akun paper ${filePath} rusak (JSON tidak valid).`);
    throw error;
  }
}

export async function savePaperAccount(filePath, account) {
  const resolved = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  const tempPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(account, null, 2) + '\n', 'utf8');
  await fs.rename(tempPath, resolved);
  return resolved;
}

/**
 * Muat (atau buat) akun paper lalu replay candle yang belum pernah diproses.
 * Jika akun sudah ada dengan strategi berbeda, lempar error agar tidak mencampur riwayat.
 */
export async function runPaperReplay({
  filePath,
  candles,
  strategyId = 'multi_momentum',
  strategyParams = {},
  settings = {},
  minBars = 60,
  reset = false,
}) {
  validateCandles(candles);
  let account = reset ? null : await loadPaperAccount(filePath);
  if (account && (account.strategyId !== strategyId || JSON.stringify(account.strategyParams) !== JSON.stringify(strategyParams || {}))) {
    throw new Error('Akun paper sudah memakai strategi/parameter berbeda. Gunakan --reset atau file state lain.');
  }
  if (!account) {
    account = createPaperAccount({ strategyId, strategyParams, settings });
  }

  const pending = account.lastCandleTime === null ? candles : candles.filter((c) => c.time > account.lastCandleTime);
  const outcome = replayPaperAccount({ account, newCandles: pending, minBars });
  await savePaperAccount(filePath, outcome.account);
  return outcome;
}
