#!/usr/bin/env node
/**
 * CLI bot trading (mode lokal, tanpa dependency eksternal).
 * Perintah: strategies, demo, backtest, scan, paper, live
 * Jalankan `node src/cli.js --help` untuk daftar opsi.
 */

import path from 'node:path';
import { getConfig, loadEnvFile } from './config.js';
import { generateSyntheticCandles, loadCandlesFromFile, validateCandles } from './data.js';
import { formatMomentumSummary } from './momentum.js';
import { runBacktest } from './backtest.js';
import { buildBracket } from './risk.js';
import { getStrategy, listStrategies, STRATEGY_IDS } from './strategies.js';
import { createPaperAccount, loadPaperAccount, replayPaperAccount, savePaperAccount } from './paperAccount.js';
import { Mt5BridgeClient } from './mt5Bridge.js';
import { scanLatestSignal, timeframeToMinutes } from './scanner.js';

function parseArgs(argv) {
  const args = [...argv];
  let command = null;
  const flags = {};
  const positionals = [];
  const booleanFlags = new Set(['json', 'reset', 'execute', 'trades', 'help', 'synthetic']);

  while (args.length) {
    const token = args.shift();
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      const rawKey = eq >= 0 ? token.slice(2, eq) : token.slice(2);
      const key = rawKey.trim();
      if (!key) throw new Error('Argumen tidak valid.');
      if (eq >= 0) {
        flags[key] = token.slice(eq + 1);
      } else if (booleanFlags.has(key)) {
        flags[key] = true;
      } else if (args.length && !args[0].startsWith('--')) {
        flags[key] = args.shift();
      } else {
        flags[key] = true;
      }
    } else if (command === null) {
      command = token;
    } else {
      positionals.push(token);
    }
  }
  return { command, flags, positionals };
}

function numberFlag(flags, name, fallback, { min = -Infinity, max = Infinity, integer = false, minExclusive = false } = {}) {
  if (flags[name] === undefined) return fallback;
  const value = Number(flags[name]);
  if (!Number.isFinite(value)) throw new Error(`--${name} harus berupa angka.`);
  if (integer && !Number.isInteger(value)) throw new Error(`--${name} harus bilangan bulat.`);
  if (minExclusive ? value <= min : value < min) throw new Error(`--${name} harus ${minExclusive ? '>' : '>='} ${min}.`);
  if (value > max) throw new Error(`--${name} harus <= ${max}.`);
  return value;
}

function numberOrFlag(flags, name, fallback) {
  if (flags[name] === undefined || flags[name] === true) return fallback;
  const value = Number(flags[name]);
  if (!Number.isFinite(value)) throw new Error(`--${name} harus berupa angka.`);
  return value;
}

function parseStrategyParams(flags) {
  if (flags.params === undefined) return {};
  if (flags.params === true) throw new Error('--params memerlukan JSON, mis. --params \'{"threshold": 20}\'.');
  let parsed;
  try {
    parsed = JSON.parse(String(flags.params));
  } catch {
    throw new Error('--params bukan JSON yang valid.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--params harus berupa objek JSON.');
  }
  return parsed;
}

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '-';
  return Number(value).toFixed(digits);
}

function formatSigned(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '-';
  const num = Number(value);
  return `${num >= 0 ? '+' : ''}${num.toFixed(digits)}`;
}

function printTable(rows, columns) {
  const widths = columns.map((col) => Math.max(col.label.length, ...rows.map((row) => String(row[col.key] ?? '').length)));
  console.log(columns.map((col, i) => col.label.padEnd(widths[i])).join('  '));
  console.log(columns.map((col, i) => '-'.repeat(widths[i])).join('  '));
  for (const row of rows) {
    console.log(columns.map((col, i) => String(row[col.key] ?? '').padEnd(widths[i])).join('  '));
  }
}

function loadEnv() {
  loadEnvFile();
  return getConfig();
}

function buildSettingsFromConfig(config, flags, baseTimeframeMinutes) {
  return {
    initialBalance: numberFlag(flags, 'balance', config.initialBalance, { min: 0, max: 1e12, minExclusive: true }),
    riskPerTradePct: numberFlag(flags, 'risk', config.riskPerTradePct, { min: 0, max: 100, minExclusive: true }),
    atrStopMultiple: numberFlag(flags, 'atr-mult', config.atrStopMultiple, { min: 0, max: 20, minExclusive: true }),
    takeProfitRR: numberFlag(flags, 'rr', config.takeProfitRR, { min: 0, max: 20, minExclusive: true }),
    feeRate: numberFlag(flags, 'fee', config.feeRate, { min: 0, max: 0.1 }),
    slippageRate: numberFlag(flags, 'slippage', config.slippageRate, { min: 0, max: 0.1 }),
    baseTimeframeMinutes,
  };
}

async function getCandlesFromFlags(flags, defaults = {}) {
  const bars = numberFlag(flags, 'bars', defaults.bars ?? 1500, { min: 60, max: 200_000, integer: true });
  const seed = numberFlag(flags, 'seed', defaults.seed ?? 42, { min: 1, max: 2 ** 31 - 1, integer: true });
  if (flags.file !== undefined && flags.file !== true) {
    const candles = await loadCandlesFromFile(String(flags.file));
    return { candles, source: `file ${flags.file}`, seed: null, bars: candles.length };
  }
  if (flags.file === true) throw new Error('--file memerlukan path CSV/JSON.');
  const baseTimeframeMinutes = defaults.baseTimeframeMinutes ?? 15;
  const candles = generateSyntheticCandles({
    bars,
    seed,
    baseTimeframeMinutes,
    startPrice: defaults.startPrice ?? 1.1,
    volatility: defaults.volatility ?? 0.0011,
  });
  return { candles, source: 'sintetis (deterministik, bukan data pasar asli)', seed, bars: candles.length };
}

function commandStrategies(flags) {
  const list = listStrategies();
  if (flags.json) {
    console.log(JSON.stringify({ strategies: list }, null, 2));
    return;
  }
  console.log('Strategi tersedia:');
  for (const strategy of list) {
    console.log(`- ${strategy.id.padEnd(18)} ${strategy.name}`);
    console.log(`  ${strategy.description}`);
    console.log(`  Parameter default: ${JSON.stringify(strategy.defaultParams)}`);
  }
}

async function commandDemo(flags) {
  const config = loadEnv();
  const requested = flags.strategy === undefined || flags.strategy === 'all' ? 'all' : String(flags.strategy);
  const ids = requested === 'all' ? STRATEGY_IDS : [requested];
  for (const id of ids) getStrategy(id);
  const baseTimeframeMinutes = numberFlag(flags, 'timeframe', 15, { min: 1, max: 1440, integer: true });
  const strategyParams = parseStrategyParams(flags);
  const { candles, source, seed, bars } = await getCandlesFromFlags(flags, { bars: 1500, seed: 42, baseTimeframeMinutes });
  const settings = buildSettingsFromConfig(config, flags, baseTimeframeMinutes);

  const results = [];
  for (const id of ids) {
    const result = runBacktest({ candles, strategyId: id, strategyParams, ...settings });
    results.push({ id, name: result.strategy.name, ...result.metrics, ...(flags.trades ? { trades: result.trades } : {}) });
  }

  if (flags.json) {
    console.log(JSON.stringify({ mode: 'demo-backtest', source, bars, seed, settings, results }, null, 2));
    return;
  }

  console.log(`Backtest demo - ${source}`);
  console.log(`Bar: ${bars}, seed: ${seed ?? '-'}, timeframe dasar: ${baseTimeframeMinutes}m, saldo awal: ${settings.initialBalance}`);
  console.log(`Risiko/trade: ${settings.riskPerTradePct}%, SL ATR x${settings.atrStopMultiple}, TP RR 1:${settings.takeProfitRR}, fee: ${settings.feeRate}, slippage: ${settings.slippageRate}`);
  console.log('');
  printTable(
    results.map((row) => ({
      id: row.id,
      trades: row.totalTrades,
      winRate: row.totalTrades ? `${formatNumber(row.winRatePct, 1)}%` : '-',
      netPct: `${formatSigned(row.netProfitPct)}%`,
      net: formatSigned(row.netProfit),
      maxDD: `${formatNumber(row.maxDrawdownPct)}%`,
      pf: formatNumber(row.profitFactor),
      fees: formatNumber(row.totalFees),
    })),
    [
      { key: 'id', label: 'Strategi' },
      { key: 'trades', label: 'Trade' },
      { key: 'winRate', label: 'Win%' },
      { key: 'netPct', label: 'Net%' },
      { key: 'net', label: 'Net' },
      { key: 'maxDD', label: 'MaxDD%' },
      { key: 'pf', label: 'PF' },
      { key: 'fees', label: 'Fees' },
    ],
  );
  console.log('');
  console.log('Catatan: hasil backtest/simulasi BUKAN jaminan profit. Data sintetis hanya untuk latihan.');
  console.log('Gunakan data nyata: node src/cli.js backtest --file data-anda.csv --strategy <id>');
}

async function commandBacktest(flags) {
  const config = loadEnv();
  if (flags.file === undefined || flags.file === true) throw new Error('backtest memerlukan --file <csv|json>.');
  const strategyId = String(flags.strategy || 'multi_momentum');
  getStrategy(strategyId);
  const strategyParams = parseStrategyParams(flags);
  const baseTimeframeMinutes = numberFlag(flags, 'timeframe', 15, { min: 1, max: 1440, integer: true });
  const candles = await loadCandlesFromFile(String(flags.file));
  const settings = buildSettingsFromConfig(config, flags, baseTimeframeMinutes);
  const result = runBacktest({ candles, strategyId, strategyParams, ...settings });
  const metrics = result.metrics;

  if (flags.json) {
    console.log(JSON.stringify({ mode: 'backtest', file: flags.file, strategy: result.strategy, settings: result.config, metrics, ...(flags.trades ? { trades: result.trades } : {}) }, null, 2));
    return;
  }

  console.log(`Backtest ${result.strategy.name} (${result.strategy.id}) dari ${candles.length} bar (${metrics.startTime} s/d ${metrics.endTime})`);
  console.log(`Saldo: ${metrics.initialBalance} -> ${metrics.finalBalance} (${formatSigned(metrics.netProfit)} / ${formatSigned(metrics.netProfitPct)}%)`);
  console.log(`Trade: ${metrics.totalTrades} (win ${metrics.wins}, loss ${metrics.losses}, winrate ${formatNumber(metrics.winRatePct)}%)`);
  console.log(`Profit factor: ${formatNumber(metrics.profitFactor)}, avg win: ${formatNumber(metrics.avgWin)}, avg loss: ${formatNumber(metrics.avgLoss)}, avg trade: ${formatNumber(metrics.avgTrade)}`);
  console.log(`Max drawdown: ${formatNumber(metrics.maxDrawdownPct)}% (${formatNumber(metrics.maxDrawdownAmount)}), fees: ${formatNumber(metrics.totalFees)}`);
  console.log(`Buy & hold: ${formatSigned(metrics.buyHoldPct)}%, sinyal dievaluasi: ${metrics.totalSignals}`);
  if (flags.trades) {
    console.log('');
    for (const trade of result.trades) {
      console.log(`#${trade.id} ${trade.side} entry ${trade.entryPrice} exit ${trade.exitPrice} qty ${trade.quantity} pnl ${formatSigned(trade.pnl)} (${trade.exitReason})`);
    }
  }
}

async function commandScan(flags) {
  loadEnvFile();
  const baseTimeframeMinutes = numberFlag(flags, 'timeframe', 15, { min: 1, max: 1440, integer: true });
  const strategyParams = parseStrategyParams(flags);
  const requested = flags.strategy === undefined || flags.strategy === 'all' ? 'all' : String(flags.strategy);
  const ids = requested === 'all' ? STRATEGY_IDS : [requested];
  for (const id of ids) getStrategy(id);
  const { candles, source, bars } = await getCandlesFromFlags(flags, { bars: 1500, seed: 42, baseTimeframeMinutes });
  validateCandles(candles);

  const scans = ids.map((id) => ({
    id,
    ...scanLatestSignal({ candles, strategyId: id, strategyParams, baseTimeframeMinutes }),
  }));

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          mode: 'scan',
          source,
          bars,
          lastCandle: scans[0].lastCandle,
          momentum: scans[0].momentum,
          signals: scans.map((scan) => ({
            strategyId: scan.strategy.id,
            name: scan.strategy.name,
            action: scan.signal.action,
            confidence: scan.signal.confidence,
            reason: scan.signal.reason,
            atr: scan.atr,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`Scan sinyal pada candle terakhir - ${source}, ${bars} bar`);
  console.log(`Candle terakhir: ${new Date(scans[0].lastCandle.time).toISOString()} close ${scans[0].lastCandle.close}`);
  console.log(`Momentum multi-timeframe: ${formatMomentumSummary(scans[0].momentum)}`);
  console.log('');
  printTable(
    scans.map((scan) => ({
      id: scan.strategy.id,
      action: scan.signal.action.toUpperCase(),
      confidence: formatNumber(scan.signal.confidence, 2),
      reason: scan.signal.reason,
    })),
    [
      { key: 'id', label: 'Strategi' },
      { key: 'action', label: 'Sinyal' },
      { key: 'confidence', label: 'Conf' },
      { key: 'reason', label: 'Alasan' },
    ],
  );
  console.log('');
  console.log('Sinyal hanya evaluasi teknikal, bukan nasihat investasi. Tidak ada order yang dikirim.');
}

async function commandPaper(flags) {
  const config = loadEnv();
  const strategyId = String(flags.strategy || 'multi_momentum');
  getStrategy(strategyId);
  const strategyParams = parseStrategyParams(flags);
  const baseTimeframeMinutes = numberFlag(flags, 'timeframe', 15, { min: 1, max: 1440, integer: true });
  const windowSize = numberFlag(flags, 'window', 200, { min: 1, max: 50_000, integer: true });
  const statePath = path.resolve(String(flags.state || 'data/paper-account.json'));
  const settings = buildSettingsFromConfig(config, flags, baseTimeframeMinutes);
  const { candles, source, bars } = await getCandlesFromFlags(flags, { bars: 900, seed: 42, baseTimeframeMinutes });

  // Replay bertahap per window agar akun paper mencatat trade yang benar-benar final per batch.
  const existing = flags.reset ? null : await loadPaperAccount(statePath);
  if (existing && (existing.strategyId !== strategyId || JSON.stringify(existing.strategyParams) !== JSON.stringify(strategyParams || {}))) {
    throw new Error('Akun paper sudah memakai strategi/parameter berbeda. Gunakan --reset atau --state lain.');
  }
  const startingTime = existing?.lastCandleTime ?? null;
  const target = startingTime === null ? candles : candles.filter((c) => c.time > startingTime);

  let account = existing ?? createPaperAccount({ strategyId, strategyParams, settings });
  let outcome = null;
  let consumed = 0;
  const newTrades = [];
  while (consumed < target.length) {
    const batch = target.slice(consumed, consumed + windowSize);
    outcome = replayPaperAccount({ account, newCandles: batch, minBars: 60 });
    account = outcome.account;
    newTrades.push(...outcome.newTrades);
    consumed += batch.length;
    if (!outcome.ready) break;
  }
  if (!outcome) {
    outcome = replayPaperAccount({ account, newCandles: [], minBars: 60 });
    account = outcome.account;
  }
  await savePaperAccount(statePath, account);

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          mode: 'paper',
          source,
          stateFile: statePath,
          availableBars: bars,
          processedBars: account.candles.length,
          processedThisRun: consumed,
          ready: outcome.ready,
          strategy: account.strategyId,
          newTrades,
          metrics: account.metrics,
          finalizedTrades: account.finalizedTradeCount,
          provisional: account.provisional,
          provisionalTrade: account.provisionalTrade,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`Paper trading replay - ${source}`);
  console.log(`State: ${statePath}`);
  console.log(`Strategi: ${account.strategyId}, bar diproses: ${account.candles.length}/${bars} (+${consumed} run ini)`);
  if (!outcome.ready) {
    console.log('Belum cukup bar untuk mulai (minimal 60 bar). Jalankan lagi dengan window lebih besar.');
    return;
  }
  console.log(`Trade final tercatat: ${account.finalizedTradeCount}${account.provisional ? ' (+1 posisi masih terbuka, mark-to-market)' : ''}`);
  for (const trade of newTrades) {
    console.log(`  BARU #${trade.id} ${trade.side} entry ${trade.entryPrice} exit ${trade.exitPrice} pnl ${formatSigned(trade.pnl)} (${trade.exitReason})`);
  }
  const m = account.metrics;
  console.log(`Saldo paper (mark-to-market): ${m.finalBalance} dari ${m.initialBalance} (${formatSigned(m.netProfitPct)}%)`);
  console.log(`Winrate: ${formatNumber(m.winRatePct)}%, max drawdown: ${formatNumber(m.maxDrawdownPct)}%, profit factor: ${formatNumber(m.profitFactor)}`);
  if (account.provisionalTrade) {
    const t = account.provisionalTrade;
    console.log(`Posisi terbuka sementara: ${t.side} @ ${t.entryPrice}, SL ${t.stopLoss}, TP ${t.takeProfit}, uPnL ${formatSigned(t.pnl)}`);
  }
  console.log('Ini simulasi paper (tanpa uang asli). Hasil bukan jaminan profit.');
}

async function commandLive(flags) {
  const config = loadEnv();
  const symbol = String(flags.symbol || 'EURUSD').toUpperCase();
  const timeframe = String(flags.timeframe || 'M15').toUpperCase();
  const baseTimeframeMinutes = timeframeToMinutes(timeframe);
  const count = numberFlag(flags, 'count', 500, { min: 60, max: 5000, integer: true });
  const strategyId = String(flags.strategy || 'multi_momentum');
  getStrategy(strategyId);
  const strategyParams = parseStrategyParams(flags);
  const volume = numberFlag(flags, 'volume', 0.01, { min: 0, max: 100, minExclusive: true });

  const client = new Mt5BridgeClient({
    baseUrl: config.mt5BridgeUrl,
    token: config.mt5BridgeToken,
    liveTradingEnabled: config.liveTradingEnabled,
  });
  const info = client.describe();
  if (!info.tokenConfigured) {
    throw new Error('MT5_BRIDGE_TOKEN belum diisi di .env/environment. Mode live tidak dijalankan.');
  }

  const health = await client.health();
  const candles = await client.getCandles({ symbol, timeframe, count });
  const scan = scanLatestSignal({ candles, strategyId, strategyParams, baseTimeframeMinutes });
  const signal = scan.signal;

  let order = null;
  let orderError = null;
  if (flags.execute && (signal.action === 'buy' || signal.action === 'sell') && Number.isFinite(scan.atr) && scan.atr > 0) {
    try {
      const bracket = buildBracket({
        side: signal.action === 'buy' ? 'long' : 'short',
        entryPrice: scan.lastCandle.close,
        atrValue: scan.atr,
        atrStopMultiple: config.atrStopMultiple,
        takeProfitRR: config.takeProfitRR,
      });
      order = await client.placeOrder({
        symbol,
        side: signal.action,
        volume,
        sl: Math.round(bracket.stopLoss * 1e6) / 1e6,
        tp: Math.round(bracket.takeProfit * 1e6) / 1e6,
        comment: `aiwd ${strategyId}`,
        magic: 20261224,
      });
    } catch (error) {
      orderError = error.message;
    }
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          mode: 'live',
          bridge: { ...info, status: health.status, dryRun: Boolean(health.dryRun) },
          symbol,
          timeframe,
          candles: candles.length,
          lastCandle: scan.lastCandle,
          momentum: scan.momentum,
          atr: scan.atr,
          strategy: scan.strategy,
          signal,
          order,
          orderError,
        },
        null,
        2,
      ),
    );
    if (orderError) process.exitCode = 1;
    return;
  }

  console.log(`Bridge: ${info.baseUrl} (${health.status}${health.dryRun ? ', simulator dry-run' : ''})`);
  console.log(`Symbol ${symbol} ${timeframe}, ${candles.length} candle. Candle terakhir ${new Date(scan.lastCandle.time).toISOString()} close ${scan.lastCandle.close}`);
  console.log(`Momentum: ${formatMomentumSummary(scan.momentum)}`);
  console.log(`Sinyal ${scan.strategy.id}: ${signal.action.toUpperCase()} (confidence ${formatNumber(signal.confidence, 2)}) - ${signal.reason}`);
  if (order) {
    console.log(`ORDER DIKIRIM ke bridge: ${order.orderId || order.order?.orderId} (dryRun=${Boolean(order.dryRun)})`);
  } else if (orderError) {
    console.error(`Order gagal/ditolak: ${orderError}`);
    process.exitCode = 1;
  } else if (signal.action === 'hold') {
    console.log('Tidak ada sinyal entry; tidak ada order dikirim.');
  } else if (!flags.execute) {
    console.log('Sinyal entry terdeteksi, tetapi order TIDAK dikirim (tambahkan --execute; LIVE_TRADING_ENABLED harus true).');
  } else {
    console.log('ATR belum tersedia; order tidak dikirim.');
  }
}

function printHelp() {
  console.log(`Bot trading lokal - perintah:
  node src/cli.js strategies [--json]
  node src/cli.js demo [--strategy all|<id>] [--bars 1500] [--seed 42] [--risk 1] [--rr 2] [--json] [--trades]
  node src/cli.js backtest --file <csv|json> [--strategy <id>] [--params JSON] [--balance N] [--json] [--trades]
  node src/cli.js scan [--file <csv|json>] [--strategy all|<id>] [--synthetic] [--bars 1500] [--json]
  node src/cli.js paper [--synthetic|--file <csv|json>] [--strategy <id>] [--window 200] [--state data/paper-account.json] [--reset] [--json]
  node src/cli.js live [--symbol EURUSD] [--timeframe M15] [--count 500] [--strategy <id>] [--volume 0.01] [--execute] [--json]

Default demo/scan/paper memakai data sintetis deterministik (bukan data pasar asli).
Order live hanya dikirim bila LIVE_TRADING_ENABLED=true, MT5_BRIDGE_TOKEN terisi, dan --execute dipakai.`);
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || flags.help) {
    printHelp();
    return;
  }
  switch (command) {
    case 'strategies':
      commandStrategies(flags);
      break;
    case 'demo':
      await commandDemo(flags);
      break;
    case 'backtest':
      await commandBacktest(flags);
      break;
    case 'scan':
      await commandScan(flags);
      break;
    case 'paper':
      await commandPaper(flags);
      break;
    case 'live':
      await commandLive(flags);
      break;
    default:
      throw new Error(`Perintah "${command}" tidak dikenal. Jalankan --help.`);
  }
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
