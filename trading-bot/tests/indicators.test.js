import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adx, atr, bollinger, ema, macd, roc, rsi, sma, stochastic } from '../src/indicators.js';
import { generateSyntheticCandles } from '../src/data.js';

describe('Indikator teknikal', () => {
  test('SMA & EMA: nilai awal null sesuai warmup dan nilai linear benar', () => {
    assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
    assert.throws(() => sma([1, 2], 0));

    const e = ema([1, 2, 3, 4, 5], 3);
    assert.deepEqual(e.slice(0, 2), [null, null]);
    assert.equal(e[2], 2);
    assert.equal(Math.round(e[3] * 1e6) / 1e6, 3);
    assert.equal(Math.round(e[4] * 1e6) / 1e6, 4);
    assert.throws(() => ema([1, 2], 1.5));
    assert.deepEqual(ema([1, 2], 5), [null, null]);
  });

  test('RSI: tren naik murni = 100, tren turun murni = 0, panjang sama', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    const down = Array.from({ length: 30 }, (_, i) => 100 - i);
    const rUp = rsi(up, 14);
    const rDown = rsi(down, 14);
    assert.equal(rUp.length, up.length);
    assert.equal(rUp[13], null);
    assert.equal(rUp[14], 100);
    assert.equal(rDown[14], 0);
    assert.equal(rsi([1, 2, 3], 14).every((v) => v === null), true);
    assert.equal(rsi(Array.from({ length: 20 }, () => 50), 14)[14], 50);
  });

  test('MACD & Bollinger: konsisten dan bebas NaN setelah warmup', () => {
    const candles = generateSyntheticCandles({ bars: 300, seed: 7 });
    const closes = candles.map((c) => c.close);
    const m = macd(closes, 12, 26, 9);
    assert.equal(m.macd.length, closes.length);
    assert.equal(m.signal.length, closes.length);
    assert.equal(m.histogram.length, closes.length);
    assert.ok(m.macd.slice(0, 25).every((v) => v === null));
    for (let i = 25; i < closes.length; i += 1) {
      assert.ok(Number.isFinite(m.macd[i]));
    }
    for (let i = 0; i < closes.length; i += 1) {
      if (m.macd[i] === null || m.signal[i] === null) {
        assert.equal(m.histogram[i], null);
      } else {
        assert.ok(Math.abs(m.histogram[i] - (m.macd[i] - m.signal[i])) < 1e-12);
      }
    }

    const b = bollinger(closes, 20, 2);
    assert.equal(b.middle.length, closes.length);
    for (let i = 0; i < 19; i += 1) {
      assert.equal(b.upper[i], null);
      assert.equal(b.lower[i], null);
    }
    for (let i = 19; i < closes.length; i += 1) {
      assert.ok(b.upper[i] > b.middle[i] && b.middle[i] > b.lower[i]);
    }
  });

  test('ATR & ADX: tersedia setelah warmup, bernilai wajar', () => {
    const candles = generateSyntheticCandles({ bars: 300, seed: 11 });
    const a = atr(candles, 14);
    assert.equal(a.length, candles.length);
    assert.equal(a[12], null);
    assert.ok(a[13] > 0);
    assert.ok(a.slice(13).every((v) => Number.isFinite(v) && v > 0));

    const d = adx(candles, 14);
    assert.equal(d.length, candles.length);
    assert.ok(d.slice(0, 27).every((v) => v === null));
    assert.ok(d[27] !== null && d[27] >= 0 && d[27] <= 100);
    assert.ok(d.slice(27).every((v) => Number.isFinite(v) && v >= 0 && v <= 100));
    assert.equal(adx(candles.slice(0, 20), 14).every((v) => v === null), true);
  });

  test('Stochastic: %K dan %D sejajar tanpa NaN; tren naik murni di 100', () => {
    const candles = generateSyntheticCandles({ bars: 200, seed: 3 });
    const s = stochastic(candles, 14, 3, 3);
    assert.equal(s.k.length, candles.length);
    assert.equal(s.d.length, candles.length);
    let seenK = 0;
    let seenD = 0;
    for (let i = 0; i < candles.length; i += 1) {
      if (s.k[i] !== null) {
        seenK += 1;
        assert.ok(s.k[i] >= 0 && s.k[i] <= 100);
      }
      if (s.d[i] !== null) {
        seenD += 1;
        assert.ok(s.d[i] >= 0 && s.d[i] <= 100);
        assert.ok(s.k[i] !== null, '%D tidak boleh tersedia sebelum %K');
      }
    }
    assert.ok(seenK > 0 && seenD > 0);
    assert.ok(seenK > seenD, '%D punya warmup tambahan');

    const rising = Array.from({ length: 30 }, (_, i) => ({
      time: Date.UTC(2025, 0, 1) + i * 900000,
      open: 100 + i,
      high: 101 + i,
      low: 99.5 + i,
      close: 101 + i,
      volume: 1,
    }));
    const sr = stochastic(rising, 14, 3, 3);
    assert.equal(sr.k[29], 100);
    assert.equal(sr.d[29], 100);
  });

  test('ROC: perubahan persentase benar', () => {
    const r = roc([100, 110, 121], 1);
    assert.deepEqual(r.map((v) => (v === null ? null : Math.round(v * 1e6) / 1e6)), [null, 10, 10]);
    assert.equal(roc([0, 0, 10], 1)[2], null);
  });
});
