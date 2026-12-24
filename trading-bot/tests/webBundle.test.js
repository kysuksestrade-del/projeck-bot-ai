import assert from 'node:assert/strict';
import vm from 'node:vm';
import { describe, test } from 'node:test';
import { buildCoreBundleSource } from '../scripts/build-web.mjs';
import { generateSyntheticCandles } from '../src/data.js';
import { runBacktest } from '../src/backtest.js';
import { scanAllStrategies } from '../src/scanner.js';
import { createPaperAccount, replayPaperAccount } from '../src/paperCore.js';
import { analyzeMultiTimeframeMomentum } from '../src/momentum.js';

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadBundle() {
  const source = buildCoreBundleSource();
  const sandbox = { window: {} };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'core.bundle.js' });
  return sandbox.window.TradingCore;
}

describe('Bundle inti WebView (APK Android)', () => {
  test('bundle terbentuk tanpa sintaks import/export dan tidak memuat modul Node.js', () => {
    const source = buildCoreBundleSource();
    assert.doesNotMatch(source, /^\s*import\s/m);
    assert.doesNotMatch(source, /^\s*export\s/m);
    assert.equal(source.includes('node:fs'), false);
    assert.equal(source.includes('node:path'), false);
    assert.match(source, /global\.TradingCore = api;/);
  });

  test('API inti tersedia dan hasilnya identik dengan modul Node.js', () => {
    const core = loadBundle();
    for (const name of [
      'validateCandles', 'generateSyntheticCandles', 'parseCsvCandles', 'toCsvCandles',
      'ema', 'rsi', 'macd', 'bollinger', 'atr', 'stochastic', 'roc', 'adx', 'clamp',
      'resampleCandles', 'prepareMomentumTimeframes', 'analyzeMomentumAt', 'analyzeMultiTimeframeMomentum',
      'getStrategy', 'listStrategies', 'STRATEGY_IDS', 'calculatePositionSize', 'buildBracket',
      'runBacktest', 'createPaperAccount', 'replayPaperAccount', 'scanLatestSignal', 'scanAllStrategies',
    ]) {
      assert.ok(name in core, `API ${name} hilang dari bundle`);
    }
    assert.equal(core.listStrategies().length, 8);
    assert.equal(core.STRATEGY_IDS.length, 8);

    const candles = core.generateSyntheticCandles({ bars: 500, seed: 42 });
    assert.deepEqual(plain(candles), generateSyntheticCandles({ bars: 500, seed: 42 }));

    const bundleResult = core.runBacktest({ candles, strategyId: 'multi_momentum' });
    const nodeResult = runBacktest({ candles, strategyId: 'multi_momentum' });
    assert.deepEqual(plain(bundleResult.metrics), plain(nodeResult.metrics));
    assert.deepEqual(plain(bundleResult.trades), plain(nodeResult.trades));

    const bundleScan = core.scanAllStrategies({ candles, baseTimeframeMinutes: 15 });
    const nodeScan = scanAllStrategies({ candles, baseTimeframeMinutes: 15 });
    assert.deepEqual(plain(bundleScan), plain(nodeScan));
    assert.deepEqual(plain(core.analyzeMultiTimeframeMomentum(candles, { baseTimeframeMinutes: 15 })), plain(analyzeMultiTimeframeMomentum(candles, { baseTimeframeMinutes: 15 })));

    const account = core.createPaperAccount({ strategyId: 'multi_momentum', settings: { initialBalance: 10_000, baseTimeframeMinutes: 15 } });
    const outcome = core.replayPaperAccount({ account, newCandles: candles.slice(0, 300), minBars: 60 });
    const nodeOutcome = replayPaperAccount({ account, newCandles: candles.slice(0, 300), minBars: 60 });
    assert.deepEqual(plain(outcome.newTrades), plain(nodeOutcome.newTrades));
    assert.equal(outcome.ready, true);
    assert.equal(outcome.account.finalizedTradeCount, nodeOutcome.account.finalizedTradeCount);
  });

  test('parseCsvCandles di bundle bisa membaca CSV', () => {
    const core = loadBundle();
    const csv = 'time,open,high,low,close,volume\n2025-01-01T00:00:00Z,1,1.2,0.9,1.1,100\n2025-01-01T00:15:00Z,1.1,1.3,1.0,1.2,120\n';
    const parsed = core.parseCsvCandles(csv);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[1].close, 1.2);
    assert.equal(core.validateCandles(parsed), true);
  });
});
