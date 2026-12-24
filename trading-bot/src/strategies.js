/**
 * Registry strategi trading. Setiap strategi bersifat causal:
 * prepare(candles, params) menghitung indikator dari seluruh data,
 * evaluate(context) hanya membaca nilai pada index saat ini dan sebelumnya.
 */

import { bollinger, clamp, ema, macd, roc, rsi, stochastic } from './indicators.js';

function signal(action, confidence, reason, meta = {}) {
  return {
    action,
    confidence: clamp(confidence, 0, 1),
    reason,
    meta,
  };
}

function hold(reason, meta = {}) {
  return signal('hold', 0, reason, meta);
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function mergedParams(defaults, params = {}) {
  const merged = { ...defaults, ...(params || {}) };
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'number') merged[key] = num(merged[key], value);
  }
  return merged;
}

const emaCrossover = {
  id: 'ema_crossover',
  name: 'EMA Crossover + Trend Filter',
  description: 'Beli saat EMA cepat memotong ke atas EMA lambat di atas tren, jual saat sebaliknya. Filter momentum mencegah melawan arus kuat.',
  defaultParams: { fast: 9, slow: 21, trend: 50, useMomentumFilter: true, momentumReject: 35 },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    const closes = candles.map((c) => c.close);
    return { closes, emaFast: ema(closes, p.fast), emaSlow: ema(closes, p.slow), emaTrend: ema(closes, p.trend) };
  },
  evaluate(context) {
    const { index, pack, params, momentum } = context;
    const p = mergedParams(this.defaultParams, params);
    if (index < 1) return hold('data belum cukup');
    const fast = pack.emaFast[index];
    const slow = pack.emaSlow[index];
    const prevFast = pack.emaFast[index - 1];
    const prevSlow = pack.emaSlow[index - 1];
    if ([fast, slow, prevFast, prevSlow].some((v) => v === null)) return hold('EMA belum siap');
    const trendValue = pack.emaTrend[index];
    const close = context.candle.close;
    const mScore = momentum?.score ?? 0;
    const crossUp = prevFast <= prevSlow && fast > slow;
    const crossDown = prevFast >= prevSlow && fast < slow;

    if (crossUp) {
      if (p.useMomentumFilter && mScore < -p.momentumReject) return hold('cross up ditolak momentum bearish kuat');
      if (trendValue === null || close < trendValue) return hold('cross up di bawah EMA tren');
      const strength = clamp(Math.abs(fast - slow) / Math.max(close * 0.01, 0.000001), 0, 1);
      return signal('buy', 0.62 + strength * 0.18 + (mScore > 0 ? 0.1 : 0), `EMA ${p.fast} memotong ke atas EMA ${p.slow}; momentum ${mScore}`);
    }
    if (crossDown) {
      if (p.useMomentumFilter && mScore > p.momentumReject) return hold('cross down ditolak momentum bullish kuat');
      if (trendValue === null || close > trendValue) return hold('cross down di atas EMA tren');
      const strength = clamp(Math.abs(fast - slow) / Math.max(close * 0.01, 0.000001), 0, 1);
      return signal('sell', 0.62 + strength * 0.18 + (mScore < 0 ? 0.1 : 0), `EMA ${p.fast} memotong ke bawah EMA ${p.slow}; momentum ${mScore}`);
    }
    return hold('belum ada crossover');
  },
};

const rsiReversal = {
  id: 'rsi_reversal',
  name: 'RSI Reversal (Oversold/Overbought)',
  description: 'Beli saat RSI keluar dari area oversold, jual saat RSI keluar dari area overbought.',
  defaultParams: { period: 14, oversold: 30, overbought: 70 },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    return { rsi: rsi(candles.map((c) => c.close), p.period) };
  },
  evaluate(context) {
    const { index, pack, params } = context;
    const p = mergedParams(this.defaultParams, params);
    if (index < 1) return hold('data belum cukup');
    const value = pack.rsi[index];
    const prev = pack.rsi[index - 1];
    if (value === null || prev === null) return hold('RSI belum siap');

    if (prev <= p.oversold && value > p.oversold) {
      const depth = clamp((p.oversold - prev) / 20, 0, 1);
      return signal('buy', 0.6 + depth * 0.25, `RSI rebound dari oversold (${prev.toFixed(1)} -> ${value.toFixed(1)})`);
    }
    if (prev >= p.overbought && value < p.overbought) {
      const height = clamp((prev - p.overbought) / 20, 0, 1);
      return signal('sell', 0.6 + height * 0.25, `RSI turun dari overbought (${prev.toFixed(1)} -> ${value.toFixed(1)})`);
    }
    return hold('RSI belum memberi sinyal reversal');
  },
};

const macdMomentum = {
  id: 'macd_momentum',
  name: 'MACD Momentum Cross',
  description: 'Beli saat histogram MACD berubah positif, jual saat berubah negatif, dengan filter momentum multi-timeframe.',
  defaultParams: { fast: 12, slow: 26, signalPeriod: 9, momentumReject: 55 },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    return { macd: macd(candles.map((c) => c.close), p.fast, p.slow, p.signalPeriod) };
  },
  evaluate(context) {
    const { index, pack, params, momentum, candle } = context;
    const p = mergedParams(this.defaultParams, params);
    if (index < 1) return hold('data belum cukup');
    const hist = pack.macd.histogram[index];
    const prevHist = pack.macd.histogram[index - 1];
    if (hist === null || prevHist === null) return hold('MACD belum siap');
    const mScore = momentum?.score ?? 0;
    const strength = clamp(Math.abs(hist) / Math.max(candle.close * 0.002, 0.000001), 0, 1);

    if (prevHist <= 0 && hist > 0) {
      if (mScore < -p.momentumReject) return hold('MACD cross up melawan momentum kuat');
      return signal('buy', 0.6 + strength * 0.25, `Histogram MACD berubah positif; momentum ${mScore}`);
    }
    if (prevHist >= 0 && hist < 0) {
      if (mScore > p.momentumReject) return hold('MACD cross down melawan momentum kuat');
      return signal('sell', 0.6 + strength * 0.25, `Histogram MACD berubah negatif; momentum ${mScore}`);
    }
    return hold('belum ada cross histogram MACD');
  },
};

const bollingerBreakout = {
  id: 'bollinger_breakout',
  name: 'Bollinger Band Breakout',
  description: 'Beli saat harga menembus band atas, jual saat menembus band bawah, dikonfirmasi momentum.',
  defaultParams: { period: 20, stdDev: 2, minMomentum: 8 },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    return { bands: bollinger(candles.map((c) => c.close), p.period, p.stdDev) };
  },
  evaluate(context) {
    const { index, pack, params, momentum, candle, prevCandle } = context;
    const p = mergedParams(this.defaultParams, params);
    if (index < 1 || !prevCandle) return hold('data belum cukup');
    const upper = pack.bands.upper[index];
    const lower = pack.bands.lower[index];
    const prevUpper = pack.bands.upper[index - 1];
    const prevLower = pack.bands.lower[index - 1];
    if ([upper, lower, prevUpper, prevLower].some((v) => v === null)) return hold('Bollinger belum siap');
    const mScore = momentum?.score ?? 0;
    const close = candle.close;
    const prevClose = prevCandle.close;

    if (prevClose <= prevUpper && close > upper) {
      if (mScore < p.minMomentum) return hold('breakout atas tanpa dukungan momentum');
      const width = clamp((close - upper) / Math.max(upper - lower, 0.000001), 0, 1);
      return signal('buy', 0.62 + width * 0.2 + clamp(mScore / 200, 0, 0.15), `Breakout band atas Bollinger; momentum ${mScore}`);
    }
    if (prevClose >= prevLower && close < lower) {
      if (mScore > -p.minMomentum) return hold('breakdown bawah tanpa dukungan momentum');
      const width = clamp((lower - close) / Math.max(upper - lower, 0.000001), 0, 1);
      return signal('sell', 0.62 + width * 0.2 + clamp(-mScore / 200, 0, 0.15), `Breakdown band bawah Bollinger; momentum ${mScore}`);
    }
    return hold('harga masih di dalam band');
  },
};

const stochasticCross = {
  id: 'stochastic_cross',
  name: 'Stochastic Oversold/Overbought Cross',
  description: 'Beli saat %K memotong %D ke atas di area oversold, jual saat memotong ke bawah di area overbought.',
  defaultParams: { kPeriod: 14, dPeriod: 3, smoothK: 3, oversold: 30, overbought: 70, trendPeriod: 50 },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    const closes = candles.map((c) => c.close);
    return { stoch: stochastic(candles, p.kPeriod, p.dPeriod, p.smoothK), trend: ema(closes, p.trendPeriod) };
  },
  evaluate(context) {
    const { index, pack, params, candle } = context;
    const p = mergedParams(this.defaultParams, params);
    if (index < 1) return hold('data belum cukup');
    const trendValue = pack.trend[index];
    if (trendValue === null) return hold('EMA tren belum siap');
    const k = pack.stoch.k[index];
    const d = pack.stoch.d[index];
    const prevK = pack.stoch.k[index - 1];
    const prevD = pack.stoch.d[index - 1];
    if ([k, d, prevK, prevD].some((v) => v === null)) return hold('Stochastic belum siap');
    if (prevK <= prevD && k > d && Math.min(prevK, k) <= p.oversold) {
      if (candle.close < trendValue) return hold('cross up Stochastic melawan tren turun');
      const depth = clamp((p.oversold - Math.min(prevK, k)) / 25, 0, 1);
      return signal('buy', 0.6 + depth * 0.22, `Stochastic cross up dari oversold (K ${k.toFixed(1)}, D ${d.toFixed(1)})`);
    }
    if (prevK >= prevD && k < d && Math.max(prevK, k) >= p.overbought) {
      if (candle.close > trendValue) return hold('cross down Stochastic melawan tren naik');
      const height = clamp((Math.max(prevK, k) - p.overbought) / 25, 0, 1);
      return signal('sell', 0.6 + height * 0.22, `Stochastic cross down dari overbought (K ${k.toFixed(1)}, D ${d.toFixed(1)})`);
    }
    return hold('belum ada cross Stochastic di area ekstrem');
  },
};

const momentumRoc = {
  id: 'momentum_roc',
  name: 'Rate of Change (ROC) Momentum',
  description: 'Beli saat momentum ROC menembus ambang positif dengan RSI sehat, jual saat menembus ambang negatif.',
  defaultParams: { period: 10, thresholdPct: 0.15, rsiPeriod: 14, rsiMinBuy: 50, rsiMaxBuy: 75, rsiMinSell: 25, rsiMaxSell: 50 },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    const closes = candles.map((c) => c.close);
    return { roc: roc(closes, p.period), rsi: rsi(closes, p.rsiPeriod) };
  },
  evaluate(context) {
    const { index, pack, params } = context;
    const p = mergedParams(this.defaultParams, params);
    if (index < 1) return hold('data belum cukup');
    const value = pack.roc[index];
    const prev = pack.roc[index - 1];
    const rsiValue = pack.rsi[index];
    if (value === null || prev === null || rsiValue === null) return hold('ROC/RSI belum siap');

    if (prev <= p.thresholdPct && value > p.thresholdPct && rsiValue >= p.rsiMinBuy && rsiValue <= p.rsiMaxBuy) {
      return signal('buy', 0.6 + clamp((value - p.thresholdPct) / 2, 0, 0.25), `ROC menembus +${p.thresholdPct}% (${value.toFixed(2)}%), RSI ${rsiValue.toFixed(1)}`);
    }
    if (prev >= -p.thresholdPct && value < -p.thresholdPct && rsiValue >= p.rsiMinSell && rsiValue <= p.rsiMaxSell) {
      return signal('sell', 0.6 + clamp((-value - p.thresholdPct) / 2, 0, 0.25), `ROC menembus -${p.thresholdPct}% (${value.toFixed(2)}%), RSI ${rsiValue.toFixed(1)}`);
    }
    return hold('ROC belum menembus ambang dengan konfirmasi RSI');
  },
};

const multiMomentum = {
  id: 'multi_momentum',
  name: 'Multi-Timeframe Momentum',
  description: 'Menggabungkan skor momentum beberapa timeframe (mis. 15m/1h/4h) dari RSI, ROC, MACD, Stochastic, dan ADX.',
  defaultParams: { threshold: 28, minAvailable: 2, requireAligned: false },
  prepare() {
    return {};
  },
  evaluate(context) {
    const { momentum, params } = context;
    const p = mergedParams(this.defaultParams, params);
    if (!momentum || momentum.availableCount < p.minAvailable) return hold('timeframe momentum belum cukup');
    const bullish = momentum.bullishCount;
    const bearish = momentum.bearishCount;
    if (momentum.score >= p.threshold && bullish > bearish && (!p.requireAligned || (momentum.aligned && bullish === momentum.availableCount))) {
      return signal(
        'buy',
        clamp(0.45 + Math.abs(momentum.score) / 120, 0, 0.95),
        `Momentum gabungan ${momentum.score} bullish (${bullish} bullish / ${bearish} bearish dari ${momentum.availableCount} timeframe)`,
      );
    }
    if (momentum.score <= -p.threshold && bearish > bullish && (!p.requireAligned || (momentum.aligned && bearish === momentum.availableCount))) {
      return signal(
        'sell',
        clamp(0.45 + Math.abs(momentum.score) / 120, 0, 0.95),
        `Momentum gabungan ${momentum.score} bearish (${bearish} bearish / ${bullish} bullish dari ${momentum.availableCount} timeframe)`,
      );
    }
    return hold(`momentum gabungan ${momentum.score} belum melewati ambang`);
  },
};

const ensemble = {
  id: 'ensemble_vote',
  name: 'Ensemble Multi-Strategi (Voting)',
  description: 'Menggabungkan voting beberapa strategi sekaligus; entry hanya jika cukup banyak strategi sepakat.',
  defaultParams: {
    strategies: ['ema_crossover', 'macd_momentum', 'rsi_reversal', 'stochastic_cross', 'momentum_roc', 'multi_momentum'],
    minVotes: 2,
    dominantRatio: 1.25,
    strategyParams: {},
  },
  prepare(candles, params = {}) {
    const p = mergedParams(this.defaultParams, params);
    const packs = {};
    for (const id of p.strategies) {
      if (id === 'ensemble_vote') continue;
      const strategy = STRATEGIES[id];
      if (!strategy) continue;
      packs[id] = strategy.prepare(candles, p.strategyParams?.[id] || {});
    }
    return { packs };
  },
  evaluate(context) {
    const { index, pack, params, momentum } = context;
    const p = mergedParams(this.defaultParams, params);
    let buyCount = 0;
    let sellCount = 0;
    let buyWeight = 0;
    let sellWeight = 0;
    const details = [];

    for (const id of p.strategies) {
      if (id === 'ensemble_vote') continue;
      const strategy = STRATEGIES[id];
      if (!strategy || !pack.packs[id]) continue;
      const subParams = p.strategyParams?.[id] || {};
      const subSignal = strategy.evaluate({
        ...context,
        pack: pack.packs[id],
        params: subParams,
        momentum,
      });
      details.push(`${id}:${subSignal.action}`);
      if (subSignal.action === 'buy') {
        buyCount += 1;
        buyWeight += 0.5 + subSignal.confidence;
      } else if (subSignal.action === 'sell') {
        sellCount += 1;
        sellWeight += 0.5 + subSignal.confidence;
      }
    }

    if (buyCount >= p.minVotes && buyWeight > sellWeight * p.dominantRatio) {
      return signal(
        'buy',
        clamp(buyWeight / Math.max(buyWeight + sellWeight, 1), 0, 0.95),
        `${buyCount} strategi bullish vs ${sellCount} bearish (${details.join(', ')})`,
        { buyCount, sellCount, details },
      );
    }
    if (sellCount >= p.minVotes && sellWeight > buyWeight * p.dominantRatio) {
      return signal(
        'sell',
        clamp(sellWeight / Math.max(buyWeight + sellWeight, 1), 0, 0.95),
        `${sellCount} strategi bearish vs ${buyCount} bullish (${details.join(', ')})`,
        { buyCount, sellCount, details },
      );
    }
    return hold(`voting belum cukup (buy ${buyCount}, sell ${sellCount})`, { buyCount, sellCount, details });
  },
};

export const STRATEGY_LIST = [
  emaCrossover,
  rsiReversal,
  macdMomentum,
  bollingerBreakout,
  stochasticCross,
  momentumRoc,
  multiMomentum,
  ensemble,
];

export const STRATEGIES = Object.fromEntries(STRATEGY_LIST.map((strategy) => [strategy.id, strategy]));
export const STRATEGY_IDS = STRATEGY_LIST.map((strategy) => strategy.id);

export function getStrategy(id) {
  const strategy = STRATEGIES[id];
  if (!strategy) {
    throw new Error(`Strategi "${id}" tidak dikenal. Pilihan: ${STRATEGY_IDS.join(', ')}`);
  }
  return strategy;
}

export function listStrategies() {
  return STRATEGY_LIST.map((strategy) => ({
    id: strategy.id,
    name: strategy.name,
    description: strategy.description,
    defaultParams: { ...strategy.defaultParams },
  }));
}
