/**
 * Indikator teknikal murni (tanpa dependency eksternal).
 * Semua fungsi mengembalikan array dengan panjang sama seperti input;
 * nilai yang belum tersedia pada warmup period bernilai null.
 */

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sma(values, period) {
  if (!Number.isInteger(period) || period <= 0) throw new Error('period SMA harus bilangan bulat > 0');
  const result = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) result[i] = sum / period;
  }
  return result;
}

export function ema(values, period) {
  if (!Number.isInteger(period) || period <= 0) throw new Error('period EMA harus bilangan bulat > 0');
  const result = new Array(values.length).fill(null);
  if (values.length < period) return result;
  const alpha = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i += 1) seed += values[i];
  let prev = seed / period;
  result[period - 1] = prev;
  for (let i = period; i < values.length; i += 1) {
    prev = values[i] * alpha + prev * (1 - alpha);
    result[i] = prev;
  }
  return result;
}

export function rsi(closes, period = 14) {
  if (!Number.isInteger(period) || period <= 0) throw new Error('period RSI harus bilangan bulat > 0');
  const result = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = closes[i] - closes[i - 1];
    if (change >= 0) avgGain += change;
    else avgLoss -= change;
  }
  avgGain /= period;
  avgLoss /= period;

  const toRsi = (gain, loss) => {
    if (gain === 0 && loss === 0) return 50;
    if (loss === 0) return 100;
    if (gain === 0) return 0;
    const rs = gain / loss;
    return 100 - 100 / (1 + rs);
  };

  result[period] = toRsi(avgGain, avgLoss);
  for (let i = period + 1; i < closes.length; i += 1) {
    const change = closes[i] - closes[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = toRsi(avgGain, avgLoss);
  }
  return result;
}

export function macd(closes, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  const fast = ema(closes, fastPeriod);
  const slow = ema(closes, slowPeriod);
  const macdLine = closes.map((_, i) => (fast[i] === null || slow[i] === null ? null : fast[i] - slow[i]));
  const validFrom = slowPeriod - 1;
  const compact = [];
  const map = [];
  for (let i = validFrom; i < closes.length; i += 1) {
    if (macdLine[i] !== null) {
      compact.push(macdLine[i]);
      map.push(i);
    }
  }
  const compactSignal = ema(compact, signalPeriod);
  const signal = new Array(closes.length).fill(null);
  for (let j = 0; j < compactSignal.length; j += 1) {
    signal[map[j]] = compactSignal[j];
  }
  const histogram = closes.map((_, i) => (macdLine[i] === null || signal[i] === null ? null : macdLine[i] - signal[i]));
  return { macd: macdLine, signal, histogram };
}

export function bollinger(closes, period = 20, stdDevMultiplier = 2) {
  const middle = sma(closes, period);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i += 1) {
    let variance = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      variance += (closes[j] - middle[i]) ** 2;
    }
    const std = Math.sqrt(variance / period);
    upper[i] = middle[i] + std * stdDevMultiplier;
    lower[i] = middle[i] - std * stdDevMultiplier;
  }
  return { middle, upper, lower };
}

export function trueRange(candles) {
  const result = new Array(candles.length).fill(null);
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    if (i === 0) {
      result[i] = c.high - c.low;
    } else {
      const prevClose = candles[i - 1].close;
      result[i] = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    }
  }
  return result;
}

export function atr(candles, period = 14) {
  const tr = trueRange(candles);
  const result = new Array(candles.length).fill(null);
  if (candles.length < period) return result;
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += tr[i];
  let prev = sum / period;
  result[period - 1] = prev;
  for (let i = period; i < candles.length; i += 1) {
    prev = (prev * (period - 1) + tr[i]) / period;
    result[i] = prev;
  }
  return result;
}

export function stochastic(candles, kPeriod = 14, dPeriod = 3, smoothK = 3) {
  const rawK = new Array(candles.length).fill(null);
  for (let i = kPeriod - 1; i < candles.length; i += 1) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j += 1) {
      if (candles[j].high > highest) highest = candles[j].high;
      if (candles[j].low < lowest) lowest = candles[j].low;
    }
    const range = highest - lowest;
    rawK[i] = range === 0 ? 50 : ((candles[i].close - lowest) / range) * 100;
  }
  const compactRaw = [];
  const rawPositions = [];
  for (let i = 0; i < rawK.length; i += 1) {
    if (rawK[i] !== null) {
      compactRaw.push(rawK[i]);
      rawPositions.push(i);
    }
  }
  const smoothedCompact = sma(compactRaw, smoothK);
  const k = new Array(candles.length).fill(null);
  const smoothedValues = [];
  const smoothedPositions = [];
  for (let j = 0; j < smoothedCompact.length; j += 1) {
    if (smoothedCompact[j] === null) continue;
    k[rawPositions[j]] = smoothedCompact[j];
    smoothedValues.push(smoothedCompact[j]);
    smoothedPositions.push(rawPositions[j]);
  }
  const compactD = sma(smoothedValues, dPeriod);
  const d = new Array(candles.length).fill(null);
  for (let j = 0; j < compactD.length; j += 1) {
    if (compactD[j] !== null) d[smoothedPositions[j]] = compactD[j];
  }
  return { k, d };
}

export function roc(closes, period = 10) {
  const result = new Array(closes.length).fill(null);
  for (let i = period; i < closes.length; i += 1) {
    const past = closes[i - period];
    if (past !== 0) result[i] = ((closes[i] - past) / Math.abs(past)) * 100;
  }
  return result;
}

export function adx(candles, period = 14) {
  const n = candles.length;
  const result = new Array(n).fill(null);
  if (n <= period) return result;

  const tr = new Array(n).fill(0);
  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);
  for (let i = 1; i < n; i += 1) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    const prevClose = candles[i - 1].close;
    tr[i] = Math.max(candles[i].high - candles[i].low, Math.abs(candles[i].high - prevClose), Math.abs(candles[i].low - prevClose));
  }

  let smoothTR = 0;
  let smoothPlus = 0;
  let smoothMinus = 0;
  for (let i = 1; i <= period; i += 1) {
    smoothTR += tr[i];
    smoothPlus += plusDM[i];
    smoothMinus += minusDM[i];
  }

  const dx = new Array(n).fill(null);
  const computeDx = (idx) => {
    if (smoothTR === 0) {
      dx[idx] = 0;
      return;
    }
    const plusDI = 100 * (smoothPlus / smoothTR);
    const minusDI = 100 * (smoothMinus / smoothTR);
    const sum = plusDI + minusDI;
    dx[idx] = sum === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / sum;
  };
  computeDx(period);

  for (let i = period + 1; i < n; i += 1) {
    smoothTR = smoothTR - smoothTR / period + tr[i];
    smoothPlus = smoothPlus - smoothPlus / period + plusDM[i];
    smoothMinus = smoothMinus - smoothMinus / period + minusDM[i];
    computeDx(i);
  }

  const firstAdxIndex = period * 2 - 1;
  if (n <= firstAdxIndex) return result;
  let dxSum = 0;
  for (let i = period; i <= firstAdxIndex; i += 1) dxSum += dx[i] ?? 0;
  let prevAdx = dxSum / period;
  result[firstAdxIndex] = prevAdx;
  for (let i = firstAdxIndex + 1; i < n; i += 1) {
    prevAdx = (prevAdx * (period - 1) + (dx[i] ?? 0)) / period;
    result[i] = prevAdx;
  }
  return result;
}
