/**
 * Momentum multi-timeframe.
 * Beberapa indikator momentum (RSI, ROC, MACD histogram, Stochastic) digabung
 * menjadi skor -100..100 per timeframe lalu dirata-rata berbobot.
 * Hanya bar timeframe yang sudah selesai yang dihitung agar tidak lookahead.
 */

import { adx, clamp, macd, rsi, roc, stochastic } from './indicators.js';
import { resampleCandles } from './resample.js';

function round(value, digits = 4) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function labelForScore(score) {
  if (score >= 20) return 'bullish';
  if (score <= -20) return 'bearish';
  return 'neutral';
}

export function computeMomentumSnapshots(candles, options = {}) {
  const {
    rsiPeriod = 14,
    rocPeriod = 10,
    macdFast = 12,
    macdSlow = 26,
    macdSignal = 9,
    stochK = 14,
    stochD = 3,
    stochSmooth = 3,
    adxPeriod = 14,
  } = options;

  const closes = candles.map((c) => c.close);
  const rsiSeries = rsi(closes, rsiPeriod);
  const rocSeries = roc(closes, rocPeriod);
  const macdSeries = macd(closes, macdFast, macdSlow, macdSignal);
  const stochSeries = stochastic(candles, stochK, stochD, stochSmooth);
  const adxSeries = adx(candles, adxPeriod);

  const snapshots = new Array(candles.length).fill(null);
  for (let i = 0; i < candles.length; i += 1) {
    const rsiValue = rsiSeries[i];
    const rocValue = rocSeries[i];
    const macdHist = macdSeries.histogram[i];
    const macdLine = macdSeries.macd[i];
    const macdSignalValue = macdSeries.signal[i];
    const stochKValue = stochSeries.k[i];
    const stochDValue = stochSeries.d[i];
    const adxValue = adxSeries[i];
    const close = closes[i];

    if (
      rsiValue === null ||
      rocValue === null ||
      macdHist === null ||
      macdLine === null ||
      macdSignalValue === null ||
      stochKValue === null ||
      stochDValue === null ||
      adxValue === null ||
      !close
    ) {
      continue;
    }

    const rsiScore = clamp((rsiValue - 50) * 2, -100, 100);
    const rocScore = clamp(rocValue * 25, -100, 100);
    const macdScore = clamp((macdHist / close) * 10_000, -100, 100);
    const stochScore = clamp((stochKValue - 50) * 1.6 + (stochKValue - stochDValue) * 2, -100, 100);
    const rawScore = rsiScore * 0.25 + rocScore * 0.25 + macdScore * 0.3 + stochScore * 0.2;
    const trendFactor = adxValue >= 25 ? 1 : adxValue >= 20 ? 0.8 : 0.55;
    const score = clamp(rawScore * trendFactor, -100, 100);

    snapshots[i] = {
      time: candles[i].time,
      close: round(close, 6),
      score: round(score, 2),
      label: labelForScore(score),
      components: {
        rsi: round(rsiValue, 2),
        rocPct: round(rocValue, 4),
        macd: round(macdLine, 6),
        macdSignal: round(macdSignalValue, 6),
        macdHistogram: round(macdHist, 6),
        stochK: round(stochKValue, 2),
        stochD: round(stochDValue, 2),
        adx: round(adxValue, 2),
      },
    };
  }
  return snapshots;
}

export function prepareMomentumTimeframes(candles, options = {}) {
  const {
    baseTimeframeMinutes = 15,
    timeframes = [baseTimeframeMinutes, 60, 240],
    weights = {},
    ...indicatorOptions
  } = options;

  if (!Array.isArray(candles) || !candles.length) throw new Error('candles tidak boleh kosong');
  if (!Number.isInteger(baseTimeframeMinutes) || baseTimeframeMinutes <= 0) {
    throw new Error('baseTimeframeMinutes harus bilangan bulat > 0');
  }

  const uniqueTimeframes = [...new Set(timeframes.map(Number))].sort((a, b) => a - b);
  for (const tf of uniqueTimeframes) {
    if (!Number.isInteger(tf) || tf < baseTimeframeMinutes || tf % baseTimeframeMinutes !== 0) {
      throw new Error(`timeframe ${tf} harus kelipatan baseTimeframeMinutes (${baseTimeframeMinutes})`);
    }
  }
  if (!uniqueTimeframes.includes(baseTimeframeMinutes)) uniqueTimeframes.unshift(baseTimeframeMinutes);

  const items = uniqueTimeframes.map((timeframeMinutes) => {
    const resampled =
      timeframeMinutes === baseTimeframeMinutes
        ? candles
        : resampleCandles(candles, baseTimeframeMinutes, timeframeMinutes);
    return {
      timeframeMinutes,
      bucketMs: timeframeMinutes * 60_000,
      candles: resampled,
      snapshots: computeMomentumSnapshots(resampled, indicatorOptions),
      weight: Number.isFinite(Number(weights[timeframeMinutes]))
        ? Number(weights[timeframeMinutes])
        : timeframeMinutes === baseTimeframeMinutes
          ? 1.2
          : 1,
    };
  });

  return { baseTimeframeMinutes, baseMs: baseTimeframeMinutes * 60_000, items, indicatorOptions };
}

function findLastCompletedIndex(candles, bucketMs, nowMs) {
  let low = 0;
  let high = candles.length - 1;
  let result = -1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (candles[mid].time + bucketMs <= nowMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

export function analyzeMomentumAt(prepared, nowMs) {
  const timeframes = prepared.items.map((item) => {
    const index = findLastCompletedIndex(item.candles, item.bucketMs, nowMs);
    const snapshot = index >= 0 ? item.snapshots[index] : null;
    if (!snapshot) {
      return {
        timeframeMinutes: item.timeframeMinutes,
        weight: item.weight,
        available: false,
        score: 0,
        label: 'neutral',
        bars: index + 1,
        components: null,
      };
    }
    return {
      timeframeMinutes: item.timeframeMinutes,
      weight: item.weight,
      available: true,
      bars: index + 1,
      time: snapshot.time,
      close: snapshot.close,
      score: snapshot.score,
      label: snapshot.label,
      components: snapshot.components,
    };
  });

  const available = timeframes.filter((item) => item.available);
  const totalWeight = available.reduce((sum, item) => sum + item.weight, 0);
  const combinedScore = totalWeight > 0
    ? available.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight
    : 0;
  const bullishCount = available.filter((item) => item.label === 'bullish').length;
  const bearishCount = available.filter((item) => item.label === 'bearish').length;
  const neutralCount = available.length - bullishCount - bearishCount;

  return {
    time: nowMs,
    availableCount: available.length,
    totalTimeframes: timeframes.length,
    score: round(combinedScore, 2) ?? 0,
    label: labelForScore(combinedScore),
    aligned:
      available.length >= 2 &&
      (bullishCount === available.length || bearishCount === available.length),
    bullishCount,
    bearishCount,
    neutralCount,
    timeframes,
  };
}

export function analyzeMultiTimeframeMomentum(candles, options = {}) {
  const prepared = prepareMomentumTimeframes(candles, options);
  const nowMs = candles[candles.length - 1].time + prepared.baseMs;
  return analyzeMomentumAt(prepared, nowMs);
}

export function formatMomentumSummary(momentum) {
  if (!momentum) return 'Momentum tidak tersedia.';
  const parts = momentum.timeframes.map((tf) => {
    if (!tf.available) return `${tf.timeframeMinutes}m: n/a`;
    return `${tf.timeframeMinutes}m: ${tf.label} (${tf.score})`;
  });
  return `Skor ${momentum.score} [${momentum.label}${momentum.aligned ? ', selaras' : ''}] | ${parts.join(' | ')}`;
}
