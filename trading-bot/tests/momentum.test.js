import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { generateSyntheticCandles } from '../src/data.js';
import { analyzeMomentumAt, analyzeMultiTimeframeMomentum, computeMomentumSnapshots, formatMomentumSummary, prepareMomentumTimeframes } from '../src/momentum.js';
import { resampleCandles } from '../src/resample.js';

describe('Momentum multi-timeframe & resampling', () => {
  test('resampleCandles menggabungkan OHLCV sesuai bucket UTC', () => {
    const base = Date.UTC(2025, 0, 1, 0, 0, 0);
    const candles = [
      { time: base, open: 10, high: 12, low: 9, close: 11, volume: 100 },
      { time: base + 900000, open: 11, high: 15, low: 10, close: 14, volume: 50 },
      { time: base + 1800000, open: 14, high: 14.5, low: 8, close: 9, volume: 70 },
      { time: base + 2700000, open: 9, high: 10, low: 7, close: 8, volume: 30 },
      { time: base + 3600000, open: 8, high: 9, low: 6, close: 7, volume: 20 },
    ];
    const out = resampleCandles(candles, 15, 60);
    assert.equal(out.length, 2);
    assert.deepEqual(out[0], { time: base, open: 10, high: 15, low: 7, close: 8, volume: 250 });
    assert.deepEqual(out[1], { time: base + 3600000, open: 8, high: 9, low: 6, close: 7, volume: 20 });
    assert.throws(() => resampleCandles(candles, 15, 20), /kelipatan/);
    assert.throws(() => resampleCandles(candles, 15, 10), /kelipatan.*>=/);
    assert.throws(() => resampleCandles(candles, 0, 30));
  });

  test('analyzeMultiTimeframeMomentum: 3 timeframe, skor -100..100, label konsisten', () => {
    const candles = generateSyntheticCandles({ bars: 800, seed: 42 });
    const prepared = prepareMomentumTimeframes(candles, { baseTimeframeMinutes: 15, timeframes: [15, 60, 240] });
    assert.deepEqual(prepared.items.map((i) => i.timeframeMinutes), [15, 60, 240]);
    assert.equal(prepared.items[0].snapshots.length, candles.length);

    const momentum = analyzeMultiTimeframeMomentum(candles, { baseTimeframeMinutes: 15, timeframes: [15, 60, 240] });
    assert.equal(momentum.availableCount, 3);
    assert.ok(momentum.score >= -100 && momentum.score <= 100);
    assert.ok(['bullish', 'bearish', 'neutral'].includes(momentum.label));
    if (momentum.score >= 20) assert.equal(momentum.label, 'bullish');
    if (momentum.score <= -20) assert.equal(momentum.label, 'bearish');
    if (momentum.score > -20 && momentum.score < 20) assert.equal(momentum.label, 'neutral');
    assert.equal(momentum.bullishCount + momentum.bearishCount + momentum.neutralCount, momentum.availableCount);
    for (const tf of momentum.timeframes) {
      assert.ok(tf.available);
      assert.ok(tf.score >= -100 && tf.score <= 100);
      assert.ok(tf.time + tf.timeframeMinutes * 60000 <= momentum.time);
    }
    assert.equal(analyzeMomentumAt(prepared, candles[candles.length - 1].time + 15 * 60000).score, momentum.score);
    assert.match(formatMomentumSummary(momentum), /15m:/);
    assert.match(formatMomentumSummary(null), /tidak tersedia/);
  });

  test('Momentum tidak memakai data masa depan (no lookahead)', () => {
    const base = generateSyntheticCandles({ bars: 500, seed: 77 });
    const modified = base.map((c, i) => {
      if (i < 360) return c;
      const factor = 1.5;
      return { ...c, open: c.open * factor, high: c.high * factor, low: c.low * factor, close: c.close * factor };
    });
    const opts = { baseTimeframeMinutes: 15, timeframes: [15, 60, 240] };
    const prepBase = prepareMomentumTimeframes(base, opts);
    const prepMod = prepareMomentumTimeframes(modified, opts);

    for (const index of [340, 355, 359]) {
      assert.deepEqual(prepBase.items[0].snapshots[index], prepMod.items[0].snapshots[index]);
    }
    const atClose = base[359].time + 15 * 60000;
    assert.deepEqual(analyzeMomentumAt(prepBase, atClose), analyzeMomentumAt(prepMod, atClose));
  });

  test('Validasi parameter momentum & warmup', () => {
    const candles = generateSyntheticCandles({ bars: 120, seed: 9 });
    assert.throws(() => prepareMomentumTimeframes([], {}), /tidak boleh kosong/);
    assert.throws(() => prepareMomentumTimeframes(candles, { baseTimeframeMinutes: 15, timeframes: [15, 20] }), /kelipatan/);
    const snapshots = computeMomentumSnapshots(candles, {});
    assert.equal(snapshots.length, candles.length);
    assert.equal(snapshots.slice(0, 30).every((s) => s === null), true);
    assert.ok(snapshots.slice(30).some((s) => s !== null));
  });
});
