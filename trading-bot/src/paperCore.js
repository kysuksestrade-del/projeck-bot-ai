/**
 * Inti paper trading murni JavaScript (tanpa modul Node.js) sehingga dapat
 * dipakai oleh CLI/test maupun bundle WebView APK Android.
 * Akun paper menyimpan riwayat candle yang sudah diproses dan pengaturan strategi.
 * Setiap replay menjalankan ulang backtest atas seluruh riwayat (deterministik, causal),
 * lalu mencatat trade baru yang sudah final (exitReason != 'end_of_data') ke akun.
 */

import { runBacktest } from './backtest.js';
import { validateCandles } from './dataCore.js';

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
  const next = JSON.parse(JSON.stringify(account));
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
