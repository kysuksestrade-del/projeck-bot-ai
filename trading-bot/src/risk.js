/**
 * Manajemen risiko: ukuran posisi berbasis risiko per trade dan bracket SL/TP berbasis ATR.
 */

export function calculatePositionSize({
  balance,
  entryPrice,
  stopPrice,
  riskPerTradePct = 1,
  maxPositionPct = 100,
}) {
  if (![balance, entryPrice, stopPrice, riskPerTradePct, maxPositionPct].every(Number.isFinite)) {
    throw new Error('Parameter position size tidak valid.');
  }
  if (balance <= 0) throw new Error('Balance harus > 0.');
  if (entryPrice <= 0 || stopPrice <= 0) throw new Error('Harga entry/stop harus > 0.');
  if (riskPerTradePct <= 0 || riskPerTradePct > 100) throw new Error('riskPerTradePct harus (0, 100].');
  if (maxPositionPct <= 0 || maxPositionPct > 100) throw new Error('maxPositionPct harus (0, 100].');

  const stopDistance = Math.abs(entryPrice - stopPrice);
  if (stopDistance <= 0) {
    throw new Error('Harga entry dan stop tidak boleh sama.');
  }
  const riskAmount = balance * (riskPerTradePct / 100);
  const rawQuantity = riskAmount / stopDistance;
  const maxNotional = balance * (maxPositionPct / 100);
  const maxQuantity = maxNotional / entryPrice;
  const cappedByMaxPosition = rawQuantity > maxQuantity;
  const quantity = Math.min(rawQuantity, maxQuantity);

  return {
    quantity: quantity > 0 ? quantity : 0,
    notional: quantity * entryPrice,
    riskAmount,
    stopDistance,
    cappedByMaxPosition,
  };
}

export function buildBracket({ side, entryPrice, atrValue, atrStopMultiple = 2, takeProfitRR = 2 }) {
  if (!['long', 'short'].includes(side)) throw new Error('side harus long atau short.');
  if (![entryPrice, atrValue, atrStopMultiple, takeProfitRR].every(Number.isFinite)) {
    throw new Error('Parameter bracket tidak valid.');
  }
  if (entryPrice <= 0) throw new Error('entryPrice harus > 0.');
  if (atrValue <= 0) throw new Error('atrValue harus > 0.');
  if (atrStopMultiple <= 0 || takeProfitRR <= 0) throw new Error('atrStopMultiple/takeProfitRR harus > 0.');

  const direction = side === 'long' ? 1 : -1;
  const stopDistance = atrValue * atrStopMultiple;
  const stopLoss = entryPrice - direction * stopDistance;
  const takeProfit = entryPrice + direction * stopDistance * takeProfitRR;
  if (stopLoss <= 0) throw new Error('Stop loss tidak valid (<= 0).');
  return { stopLoss, takeProfit, stopDistance, riskReward: takeProfitRR };
}
