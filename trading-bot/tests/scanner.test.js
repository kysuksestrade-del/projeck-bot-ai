import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { generateSyntheticCandles } from '../src/data.js';
import { scanAllStrategies, scanLatestSignal, timeframeToMinutes } from '../src/scanner.js';

describe('Scanner sinyal candle terakhir', () => {
  test('timeframeToMinutes memetakan timeframe umum dan menolak yang tidak didukung', () => {
    assert.equal(timeframeToMinutes('M15'), 15);
    assert.equal(timeframeToMinutes('h1'), 60);
    assert.equal(timeframeToMinutes('D1'), 1440);
    assert.throws(() => timeframeToMinutes('M7'), /tidak didukung/);
  });

  test('scanLatestSignal mengembalikan momentum, ATR, dan sinyal untuk semua strategi', () => {
    const candles = generateSyntheticCandles({ bars: 600, seed: 42 });
    for (const strategyId of ['ema_crossover', 'rsi_reversal', 'macd_momentum', 'bollinger_breakout', 'stochastic_cross', 'momentum_roc', 'multi_momentum', 'ensemble_vote']) {
      const scan = scanLatestSignal({ candles, strategyId, baseTimeframeMinutes: 15 });
      assert.equal(scan.strategy.id, strategyId);
      assert.equal(scan.lastCandle.time, candles[candles.length - 1].time);
      assert.ok(scan.atr > 0);
      assert.ok(scan.momentum.availableCount >= 2);
      assert.ok(scan.momentum.time >= scan.lastCandle.time + 15 * 60000);
      assert.ok(['buy', 'sell', 'hold'].includes(scan.signal.action));
      assert.ok(scan.signal.confidence >= 0 && scan.signal.confidence <= 1);
      assert.equal(typeof scan.signal.reason, 'string');
    }
  });

  test('scanAllStrategies sama dengan scanLatestSignal per strategi', () => {
    const candles = generateSyntheticCandles({ bars: 650, seed: 42 });
    const all = scanAllStrategies({ candles, baseTimeframeMinutes: 15 });
    assert.equal(all.signals.length, 8);
    assert.ok(all.atr > 0);
    assert.equal(all.lastCandle.time, candles[candles.length - 1].time);
    for (const row of all.signals) {
      const single = scanLatestSignal({ candles, strategyId: row.id, baseTimeframeMinutes: 15 });
      assert.deepEqual(row.signal, single.signal, row.id);
      assert.deepEqual(all.momentum, single.momentum, row.id);
      assert.equal(all.atr, single.atr);
    }
    assert.throws(() => scanAllStrategies({ candles: candles.slice(0, 1) }), /minimal 2 bar/);
    assert.throws(() => scanAllStrategies({ candles, baseTimeframeMinutes: 0 }), /baseTimeframeMinutes/);
  });

  test('scanLatestSignal memvalidasi input', () => {
    const candles = generateSyntheticCandles({ bars: 100, seed: 2 });
    assert.throws(() => scanLatestSignal({ candles: candles.slice(0, 1) }), /minimal 2 bar/);
    assert.throws(() => scanLatestSignal({ candles, strategyId: 'tidak_ada' }), /tidak dikenal/);
    assert.throws(() => scanLatestSignal({ candles, baseTimeframeMinutes: 0 }), /baseTimeframeMinutes/);
  });
});
