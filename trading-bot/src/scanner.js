/**
 * Scanner sinyal pada candle terakhir yang sudah close (causal, tanpa lookahead).
 * Dipakai oleh CLI `scan` dan `live`.
 */

import { atr } from './indicators.js';
import { analyzeMomentumAt, prepareMomentumTimeframes } from './momentum.js';
import { STRATEGY_IDS, getStrategy } from './strategies.js';
import { validateCandles } from './dataCore.js';

export const TIMEFRAME_MINUTES = Object.freeze({
  M1: 1,
  M5: 5,
  M15: 15,
  M30: 30,
  H1: 60,
  H4: 240,
  D1: 1440,
});

export function timeframeToMinutes(timeframe) {
  const minutes = TIMEFRAME_MINUTES[String(timeframe || '').trim().toUpperCase()];
  if (!minutes) throw new Error(`Timeframe "${timeframe}" tidak didukung. Pilihan: ${Object.keys(TIMEFRAME_MINUTES).join(', ')}`);
  return minutes;
}

export function scanLatestSignal({
  candles,
  strategyId = 'multi_momentum',
  strategyParams = {},
  baseTimeframeMinutes = 15,
  atrPeriod = 14,
  momentumTimeframes = null,
  momentumOptions = {},
}) {
  validateCandles(candles);
  if (!Number.isInteger(baseTimeframeMinutes) || baseTimeframeMinutes <= 0) {
    throw new Error('baseTimeframeMinutes harus bilangan bulat > 0.');
  }
  const strategy = getStrategy(strategyId);
  const pack = strategy.prepare(candles, strategyParams);
  const timeframes = Array.isArray(momentumTimeframes) && momentumTimeframes.length
    ? momentumTimeframes
    : [baseTimeframeMinutes, baseTimeframeMinutes * 4, baseTimeframeMinutes * 16];
  const prepared = prepareMomentumTimeframes(candles, {
    baseTimeframeMinutes,
    timeframes,
    ...momentumOptions,
  });
  const lastIndex = candles.length - 1;
  const lastCandle = candles[lastIndex];
  const baseMs = baseTimeframeMinutes * 60_000;
  const momentum = analyzeMomentumAt(prepared, lastCandle.time + baseMs);
  const signal = strategy.evaluate({
    index: lastIndex,
    candle: lastCandle,
    prevCandle: lastIndex > 0 ? candles[lastIndex - 1] : null,
    candles,
    pack,
    momentum,
    params: strategyParams,
  });
  const atrSeries = atr(candles, atrPeriod);

  return {
    strategy: { id: strategy.id, name: strategy.name, params: { ...strategy.defaultParams, ...(strategyParams || {}) } },
    lastCandle,
    momentum,
    atr: atrSeries[lastIndex],
    signal,
  };
}

/**
 * Scan seluruh strategi pada candle close terakhir sekaligus, dengan perhitungan
 * momentum multi-timeframe yang sama (dihitung sekali) untuk semua strategi.
 */
export function scanAllStrategies({
  candles,
  baseTimeframeMinutes = 15,
  atrPeriod = 14,
  momentumTimeframes = null,
  momentumOptions = {},
}) {
  validateCandles(candles);
  if (!Number.isInteger(baseTimeframeMinutes) || baseTimeframeMinutes <= 0) {
    throw new Error('baseTimeframeMinutes harus bilangan bulat > 0.');
  }
  const timeframes = Array.isArray(momentumTimeframes) && momentumTimeframes.length
    ? momentumTimeframes
    : [baseTimeframeMinutes, baseTimeframeMinutes * 4, baseTimeframeMinutes * 16];
  const prepared = prepareMomentumTimeframes(candles, {
    baseTimeframeMinutes,
    timeframes,
    ...momentumOptions,
  });
  const lastIndex = candles.length - 1;
  const lastCandle = candles[lastIndex];
  const baseMs = baseTimeframeMinutes * 60_000;
  const momentum = analyzeMomentumAt(prepared, lastCandle.time + baseMs);
  const atrSeries = atr(candles, atrPeriod);

  const signals = STRATEGY_IDS.map((id) => {
    const strategy = getStrategy(id);
    const pack = strategy.prepare(candles, {});
    const signal = strategy.evaluate({
      index: lastIndex,
      candle: lastCandle,
      prevCandle: lastIndex > 0 ? candles[lastIndex - 1] : null,
      candles,
      pack,
      momentum,
      params: {},
    });
    return { id: strategy.id, name: strategy.name, signal };
  });

  return {
    lastCandle,
    momentum,
    atr: atrSeries[lastIndex],
    signals,
  };
}
