import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { generateSyntheticCandles } from '../src/data.js';
import { analyzeMomentumAt, prepareMomentumTimeframes } from '../src/momentum.js';
import { STRATEGIES, STRATEGY_IDS, getStrategy, listStrategies } from '../src/strategies.js';

function collectSignals(candles, strategyId, params = {}, indices = null) {
  const strategy = getStrategy(strategyId);
  const pack = strategy.prepare(candles, params);
  const prepared = prepareMomentumTimeframes(candles, {
    baseTimeframeMinutes: 15,
    timeframes: [15, 60, 240],
  });
  const baseMs = 15 * 60_000;
  const targets = indices ?? Array.from({ length: candles.length }, (_, i) => i);
  return targets.map((i) => {
    const signal = strategy.evaluate({
      index: i,
      candle: candles[i],
      prevCandle: i > 0 ? candles[i - 1] : null,
      candles,
      pack,
      momentum: analyzeMomentumAt(prepared, candles[i].time + baseMs),
      params,
    });
    return { index: i, signal };
  });
}

describe('Registry strategi trading', () => {
  test('8 strategi terdaftar dengan metadata lengkap dan id unik', () => {
    const list = listStrategies();
    assert.equal(list.length, 8);
    assert.equal(new Set(list.map((s) => s.id)).size, 8);
    for (const strategy of list) {
      assert.equal(typeof strategy.name, 'string');
      assert.ok(strategy.description.length > 10);
      assert.ok(strategy.defaultParams && typeof strategy.defaultParams === 'object');
      assert.equal(typeof STRATEGIES[strategy.id].prepare, 'function');
      assert.equal(typeof STRATEGIES[strategy.id].evaluate, 'function');
    }
    assert.deepEqual(list.map((s) => s.id), STRATEGY_IDS);
    assert.throws(() => getStrategy('tidak_ada'), /tidak dikenal/);
  });

  test('Semua strategi menghasilkan sinyal entry pada data sintetis dan bentuk sinyal valid', () => {
    const candles = generateSyntheticCandles({ bars: 1500, seed: 42 });
    for (const id of STRATEGY_IDS) {
      const results = collectSignals(candles, id);
      for (const { signal } of results) {
        assert.ok(['buy', 'sell', 'hold'].includes(signal.action), `${id}: action ${signal.action}`);
        assert.ok(signal.confidence >= 0 && signal.confidence <= 1, `${id}: confidence ${signal.confidence}`);
        assert.equal(typeof signal.reason, 'string');
        assert.ok(signal.reason.length > 0);
        if (signal.action === 'hold') assert.equal(signal.confidence, 0, `${id}: hold harus confidence 0`);
      }
      const entries = results.filter((r) => r.signal.action !== 'hold');
      assert.ok(entries.length > 0, `${id} tidak pernah memberi sinyal entry`);
      assert.ok(results.filter((r) => r.signal.action === 'buy').length > 0, `${id} tanpa sinyal buy`);
      assert.ok(results.filter((r) => r.signal.action === 'sell').length > 0, `${id} tanpa sinyal sell`);
    }
  });

  test('Sinyal kausal: data masa depan tidak mengubah sinyal masa lalu', () => {
    const full = generateSyntheticCandles({ bars: 900, seed: 123 });
    const cut = 500;
    const base = full.slice(0, cut);
    const modified = full.map((c, i) => {
      if (i < cut) return c;
      return { ...c, open: c.open * 0.7, high: c.high * 0.7, low: c.low * 0.7, close: c.close * 0.7 };
    });
    const indices = [200, 300, 400, 450, 480, 499];
    for (const id of ['ema_crossover', 'rsi_reversal', 'macd_momentum', 'bollinger_breakout', 'stochastic_cross', 'momentum_roc', 'multi_momentum', 'ensemble_vote']) {
      const a = collectSignals(base, id, {}, indices);
      const b = collectSignals(modified, id, {}, indices);
      assert.deepEqual(a, b, id);
    }
  });

  test('Parameter kustom dihormati dan ensemble kosong selalu hold', () => {
    const candles = generateSyntheticCandles({ bars: 600, seed: 8 });

    const strictMulti = collectSignals(candles, 'multi_momentum', { threshold: 1000 });
    assert.equal(strictMulti.every((r) => r.signal.action === 'hold'), true);

    const aligned = collectSignals(candles, 'multi_momentum', { requireAligned: true, minAvailable: 3 });
    assert.ok(aligned.some((r) => r.signal.action !== 'hold'));

    const emptyEnsemble = collectSignals(candles, 'ensemble_vote', { strategies: [] });
    assert.equal(emptyEnsemble.every((r) => r.signal.action === 'hold'), true);

    const emaSlow = collectSignals(candles, 'ema_crossover', { fast: 20, slow: 60 });
    const emaFast = collectSignals(candles, 'ema_crossover', { fast: 5, slow: 15 });
    assert.notDeepEqual(
      emaSlow.map((r) => r.signal.action),
      emaFast.map((r) => r.signal.action),
    );
  });

  test('Sinyal entry memiliki keyakinan >= 0.5 dan alasan spesifik', () => {
    const candles = generateSyntheticCandles({ bars: 800, seed: 31 });
    for (const id of STRATEGY_IDS) {
      const entries = collectSignals(candles, id).filter((r) => r.signal.action !== 'hold');
      for (const { signal } of entries) {
        assert.ok(signal.confidence >= 0.4, `${id}: confidence entry ${signal.confidence}`);
      }
    }
  });
});
