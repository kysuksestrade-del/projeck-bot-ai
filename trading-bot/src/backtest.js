/**
 * Backtest event-driven (long & short) tanpa lookahead:
 * sinyal dievaluasi di close candle i, dieksekusi di open candle i+1.
 * Stop loss / take profit dicek dengan high/low candle; jika keduanya tersentuh
 * dalam satu candle, stop loss dianggap kena lebih dulu (konservatif).
 */

import { atr } from './indicators.js';
import { analyzeMomentumAt, prepareMomentumTimeframes } from './momentum.js';
import { buildBracket, calculatePositionSize } from './risk.js';
import { getStrategy } from './strategies.js';

function round(value, digits = 6) {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 2) throw new Error('candles minimal 2 bar.');
  let prevTime = -Infinity;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    if (!c || ![c.time, c.open, c.high, c.low, c.close].every(Number.isFinite)) {
      throw new Error(`candle #${i} tidak valid.`);
    }
    if (!(c.high >= c.low) || c.low <= 0 || c.high <= 0) throw new Error(`candle #${i} memiliki harga tidak valid.`);
    if (c.time <= prevTime) throw new Error('candles harus terurut naik berdasarkan waktu.');
    prevTime = c.time;
  }
}

function validateNumber(name, value, { min = -Infinity, max = Infinity, integer = false, minExclusive = false } = {}) {
  if (!Number.isFinite(value)) throw new Error(`${name} harus angka.`);
  if (integer && !Number.isInteger(value)) throw new Error(`${name} harus bilangan bulat.`);
  if (minExclusive ? value <= min : value < min) throw new Error(`${name} harus >= ${min}.`);
  if (value > max) throw new Error(`${name} harus <= ${max}.`);
}

export function runBacktest(options = {}) {
  const {
    candles,
    strategyId = 'multi_momentum',
    strategyParams = {},
    initialBalance = 10_000,
    riskPerTradePct = 1,
    maxPositionPct = 100,
    atrPeriod = 14,
    atrStopMultiple = 2,
    takeProfitRR = 2,
    feeRate = 0.0002,
    slippageRate = 0.0002,
    baseTimeframeMinutes = 15,
    momentumTimeframes = null,
    momentumOptions = {},
    minConfidence = 0,
    cooldownBars = 2,
  } = options;

  validateCandles(candles);
  validateNumber('initialBalance', initialBalance, { min: 0, minExclusive: true });
  validateNumber('riskPerTradePct', riskPerTradePct, { min: 0, max: 100, minExclusive: true });
  validateNumber('maxPositionPct', maxPositionPct, { min: 0, max: 100, minExclusive: true });
  validateNumber('atrPeriod', atrPeriod, { min: 2, integer: true });
  validateNumber('atrStopMultiple', atrStopMultiple, { min: 0, max: 20, minExclusive: true });
  validateNumber('takeProfitRR', takeProfitRR, { min: 0, max: 20, minExclusive: true });
  validateNumber('feeRate', feeRate, { min: 0, max: 0.1 });
  validateNumber('slippageRate', slippageRate, { min: 0, max: 0.1 });
  validateNumber('baseTimeframeMinutes', baseTimeframeMinutes, { min: 1, integer: true });
  validateNumber('minConfidence', minConfidence, { min: 0, max: 1 });
  validateNumber('cooldownBars', cooldownBars, { min: 0, integer: true });

  const strategy = getStrategy(strategyId);
  const effectiveParams = { ...strategy.defaultParams, ...(strategyParams || {}) };
  const pack = strategy.prepare(candles, strategyParams);
  const atrSeries = atr(candles, atrPeriod);
  const timeframes =
    Array.isArray(momentumTimeframes) && momentumTimeframes.length
      ? momentumTimeframes
      : [baseTimeframeMinutes, baseTimeframeMinutes * 4, baseTimeframeMinutes * 16];
  const momentumSeries = prepareMomentumTimeframes(candles, {
    baseTimeframeMinutes,
    timeframes,
    ...momentumOptions,
  });

  const baseMs = baseTimeframeMinutes * 60_000;
  const n = candles.length;
  let balance = initialBalance;
  let position = null;
  let pending = null;
  let lastExitIndex = -Infinity;
  let peakEquity = initialBalance;
  let maxDrawdownPct = 0;
  let maxDrawdownAmount = 0;
  let totalFees = 0;
  let totalSignals = 0;
  const trades = [];
  const equityCurve = [];

  function markEquity(price) {
    if (!position) return balance;
    const direction = position.side === 'long' ? 1 : -1;
    return balance + direction * (price - position.entryPrice) * position.quantity;
  }

  function closePosition(exitPrice, reason, index, candle) {
    if (!position) return null;
    const direction = position.side === 'long' ? 1 : -1;
    const gross = direction * (exitPrice - position.entryPrice) * position.quantity;
    const exitFee = Math.abs(exitPrice * position.quantity) * feeRate;
    const net = gross - exitFee - position.entryFee;
    balance += gross - exitFee;
    totalFees += exitFee;

    const trade = {
      id: trades.length + 1,
      side: position.side,
      entryIndex: position.entryIndex,
      exitIndex: index,
      entryTime: new Date(position.entryTime).toISOString(),
      exitTime: new Date(candle.time + baseMs).toISOString(),
      entryPrice: round(position.entryPrice),
      exitPrice: round(exitPrice),
      quantity: round(position.quantity, 8),
      stopLoss: round(position.stopLoss),
      takeProfit: round(position.takeProfit),
      pnl: round(net, 2),
      returnOnRiskPct: round((net / position.riskAmount) * 100, 2),
      returnOnNotionalPct: round((net / (position.entryPrice * position.quantity)) * 100, 4),
      fees: round(position.entryFee + exitFee, 4),
      barsHeld: index - position.entryIndex,
      exitReason: reason,
      signalReason: position.signalReason,
      confidence: round(position.confidence, 3),
    };
    trades.push(trade);
    position = null;
    lastExitIndex = index;
    return trade;
  }

  function openPosition(action, index, candle, entryPlan) {
    const direction = action === 'buy' ? 1 : -1;
    const side = direction === 1 ? 'long' : 'short';
    const fillPrice = candle.open * (1 + direction * slippageRate);
    if (!(fillPrice > 0)) return false;

    let bracket;
    try {
      bracket = buildBracket({
        side,
        entryPrice: fillPrice,
        atrValue: entryPlan.atr,
        atrStopMultiple,
        takeProfitRR,
      });
    } catch {
      return false;
    }

    let sizing;
    try {
      sizing = calculatePositionSize({
        balance,
        entryPrice: fillPrice,
        stopPrice: bracket.stopLoss,
        riskPerTradePct,
        maxPositionPct,
      });
    } catch {
      return false;
    }
    if (!(sizing.quantity > 0) || !(sizing.notional > 0)) return false;

    const entryFee = sizing.notional * feeRate;
    balance -= entryFee;
    totalFees += entryFee;
    position = {
      side,
      entryIndex: index,
      entryTime: candle.time,
      entryPrice: fillPrice,
      quantity: sizing.quantity,
      stopLoss: bracket.stopLoss,
      takeProfit: bracket.takeProfit,
      entryFee,
      riskAmount: sizing.riskAmount,
      signalReason: entryPlan.reason,
      confidence: entryPlan.confidence,
    };
    return true;
  }

  for (let i = 0; i < n; i += 1) {
    const candle = candles[i];
    const prevCandle = i > 0 ? candles[i - 1] : null;

    // 1. Eksekusi sinyal pending di open candle ini (dari close candle sebelumnya).
    if (pending && !position) {
      const cooldownPassed = i - lastExitIndex > cooldownBars;
      if (pending.fromReversal || cooldownPassed) {
        openPosition(pending.action, i, candle, pending);
      }
    }
    pending = null;

    // 2. Kelola posisi yang sedang terbuka dengan high/low candle (stop loss dicek lebih dulu).
    if (position) {
      const isLong = position.side === 'long';
      const hitStop = isLong ? candle.low <= position.stopLoss : candle.high >= position.stopLoss;
      const hitTake = isLong ? candle.high >= position.takeProfit : candle.low <= position.takeProfit;
      if (hitStop) {
        const stopFill = position.stopLoss * (1 - (isLong ? 1 : -1) * slippageRate);
        closePosition(stopFill, 'stop_loss', i, candle);
      } else if (hitTake) {
        closePosition(position.takeProfit, 'take_profit', i, candle);
      }
    }

    // 3. Evaluasi sinyal strategi di close candle ini (hanya data sampai i).
    const momentum = analyzeMomentumAt(momentumSeries, candle.time + baseMs);
    const signal = strategy.evaluate({
      index: i,
      candle,
      prevCandle,
      candles,
      pack,
      momentum,
      params: strategyParams,
    });

    if (signal && signal.action !== 'hold' && Number.isFinite(signal.confidence) && signal.confidence >= minConfidence) {
      totalSignals += 1;
      if (position) {
        const positionDirection = position.side === 'long' ? 1 : -1;
        const signalDirection = signal.action === 'buy' ? 1 : -1;
        if (positionDirection !== signalDirection) {
          const exitPrice = candle.close * (1 - positionDirection * slippageRate);
          closePosition(exitPrice, 'opposite_signal', i, candle);
          const atrValue = atrSeries[i];
          if (atrValue !== null && atrValue > 0) {
            pending = {
              action: signal.action,
              atr: atrValue,
              reason: signal.reason,
              confidence: signal.confidence,
              signalIndex: i,
              fromReversal: true,
            };
          }
        }
      } else {
        const atrValue = atrSeries[i];
        if (atrValue !== null && atrValue > 0) {
          pending = {
            action: signal.action,
            atr: atrValue,
            reason: signal.reason,
            confidence: signal.confidence,
            signalIndex: i,
            fromReversal: false,
          };
        }
      }
    }

    // 4. Catat equity (mark-to-market di close).
    const equity = markEquity(candle.close);
    if (equity > peakEquity) peakEquity = equity;
    const drawdownAmount = Math.max(0, peakEquity - equity);
    const drawdownPct = peakEquity > 0 ? (drawdownAmount / peakEquity) * 100 : 0;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;
    if (drawdownAmount > maxDrawdownAmount) maxDrawdownAmount = drawdownAmount;
    equityCurve.push({
      time: candle.time,
      equity: round(equity, 2),
      balance: round(balance, 2),
      drawdownPct: round(drawdownPct, 3),
    });
  }

  // Tutup posisi tersisa di akhir data.
  if (position) {
    const lastIndex = n - 1;
    const lastCandle = candles[lastIndex];
    const direction = position.side === 'long' ? 1 : -1;
    closePosition(lastCandle.close * (1 - direction * slippageRate), 'end_of_data', lastIndex, lastCandle);
    if (equityCurve.length) {
      equityCurve[equityCurve.length - 1].equity = round(balance, 2);
      equityCurve[equityCurve.length - 1].balance = round(balance, 2);
    }
  }

  const finalBalance = balance;
  const netProfit = finalBalance - initialBalance;
  const wins = trades.filter((trade) => trade.pnl > 0);
  const losses = trades.filter((trade) => trade.pnl <= 0);
  const grossProfit = wins.reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, trade) => sum + trade.pnl, 0));
  const firstClose = candles[0].close;
  const lastClose = candles[n - 1].close;

  const metrics = {
    initialBalance: round(initialBalance, 2),
    finalBalance: round(finalBalance, 2),
    netProfit: round(netProfit, 2),
    netProfitPct: round((netProfit / initialBalance) * 100, 2),
    totalTrades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: trades.length ? round((wins.length / trades.length) * 100, 2) : 0,
    grossProfit: round(grossProfit, 2),
    grossLoss: round(grossLoss, 2),
    profitFactor: grossLoss > 0 ? round(grossProfit / grossLoss, 2) : null,
    avgTrade: trades.length ? round(netProfit / trades.length, 2) : 0,
    avgWin: wins.length ? round(grossProfit / wins.length, 2) : 0,
    avgLoss: losses.length ? round(-grossLoss / losses.length, 2) : 0,
    maxDrawdownPct: round(maxDrawdownPct, 2),
    maxDrawdownAmount: round(maxDrawdownAmount, 2),
    totalFees: round(totalFees, 2),
    totalSignals,
    buyHoldPct: round(((lastClose - firstClose) / firstClose) * 100, 2),
    bars: n,
    startTime: new Date(candles[0].time).toISOString(),
    endTime: new Date(candles[n - 1].time + baseMs).toISOString(),
  };

  return {
    strategy: {
      id: strategy.id,
      name: strategy.name,
      params: effectiveParams,
    },
    config: {
      initialBalance,
      riskPerTradePct,
      maxPositionPct,
      atrPeriod,
      atrStopMultiple,
      takeProfitRR,
      feeRate,
      slippageRate,
      baseTimeframeMinutes,
      momentumTimeframes: momentumSeries.items.map((item) => item.timeframeMinutes),
      minConfidence,
      cooldownBars,
    },
    metrics,
    trades,
    equityCurve,
  };
}
