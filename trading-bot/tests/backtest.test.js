import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { generateSyntheticCandles } from '../src/data.js';
import { runBacktest } from '../src/backtest.js';
import { getStrategy } from '../src/strategies.js';
import { DEFAULT_PAPER_SETTINGS } from '../src/paperAccount.js';

describe('Backtest event-driven', () => {
  test('Struktur hasil, akuntansi trade, dan metrik konsisten', () => {
    const candles = generateSyntheticCandles({ bars: 800, seed: 42 });
    const result = runBacktest({ candles, strategyId: 'multi_momentum', initialBalance: 10_000 });

    assert.equal(result.strategy.id, 'multi_momentum');
    assert.equal(result.equityCurve.length, candles.length);
    const m = result.metrics;
    assert.equal(m.wins + m.losses, m.totalTrades);
    assert.equal(m.totalTrades, result.trades.length);
    assert.ok(m.totalTrades > 0);
    assert.ok(Math.abs(m.finalBalance - (m.initialBalance + m.netProfit)) < 0.011);
    assert.ok(Math.abs(m.netProfitPct - (m.netProfit / m.initialBalance) * 100) < 0.01);
    assert.ok(m.maxDrawdownPct >= 0 && m.maxDrawdownAmount >= 0);
    assert.ok(m.totalFees > 0);
    assert.equal(m.bars, candles.length);
    assert.equal(m.startTime, new Date(candles[0].time).toISOString());
    assert.equal(m.endTime, new Date(candles[candles.length - 1].time + 15 * 60000).toISOString());

    const sumPnl = result.trades.reduce((sum, t) => sum + t.pnl, 0);
    assert.ok(
      Math.abs(sumPnl - m.netProfit) <= result.trades.length * 0.02 + 0.05,
      `jumlah pnl trade (${sumPnl}) harus mendekati netProfit (${m.netProfit})`,
    );

    const feeTotal = result.trades.reduce((sum, t) => sum + t.fees, 0);
    assert.ok(Math.abs(feeTotal - m.totalFees) <= result.trades.length * 0.002 + 0.05);

    let prevExit = -1;
    const allowedReasons = new Set(['stop_loss', 'take_profit', 'opposite_signal', 'end_of_data']);
    for (const trade of result.trades) {
      assert.ok(allowedReasons.has(trade.exitReason), trade.exitReason);
      assert.ok(trade.entryIndex > prevExit, 'trade baru harus setelah exit trade sebelumnya');
      assert.ok(trade.entryIndex >= 1, 'entry minimal di candle setelah sinyal');
      assert.ok(trade.exitIndex >= trade.entryIndex);
      assert.ok(trade.quantity > 0);
      assert.ok(trade.entryPrice > 0 && trade.exitPrice > 0);
      if (trade.side === 'long') {
        assert.ok(trade.stopLoss < trade.entryPrice && trade.takeProfit > trade.entryPrice);
      } else {
        assert.ok(trade.stopLoss > trade.entryPrice && trade.takeProfit < trade.entryPrice);
      }
      prevExit = trade.exitIndex;
    }

    for (let i = 0; i < result.equityCurve.length; i += 1) {
      const point = result.equityCurve[i];
      assert.ok(Number.isFinite(point.equity) && point.equity > 0);
      assert.ok(point.drawdownPct >= 0);
    }
  });

  test('Deterministik: input sama menghasilkan hasil sama', () => {
    const candles = generateSyntheticCandles({ bars: 500, seed: 5 });
    const a = runBacktest({ candles, strategyId: 'ensemble_vote' });
    const b = runBacktest({ candles, strategyId: 'ensemble_vote' });
    assert.deepEqual(a, b);
  });

  test('Fee lebih tinggi mengurangi hasil akhir', () => {
    const candles = generateSyntheticCandles({ bars: 600, seed: 17 });
    const noFee = runBacktest({ candles, strategyId: 'multi_momentum', feeRate: 0 });
    const withFee = runBacktest({ candles, strategyId: 'multi_momentum', feeRate: 0.002 });
    assert.equal(noFee.metrics.totalFees, 0);
    assert.ok(withFee.metrics.totalFees > noFee.metrics.totalFees);
    assert.ok(withFee.metrics.finalBalance < noFee.metrics.finalBalance);
    assert.ok(noFee.metrics.totalTrades > 0);
  });

  test('Tanpa lookahead: mengubah candle masa depan tidak mengubah trade yang sudah selesai', () => {
    const full = generateSyntheticCandles({ bars: 700, seed: 23 });
    const cut = 500;
    const modified = full.map((c, i) => {
      if (i < cut) return c;
      const factor = 0.55;
      return { ...c, open: c.open * factor, high: c.high * factor, low: c.low * factor, close: c.close * factor };
    });
    for (const strategyId of ['multi_momentum', 'macd_momentum', 'ensemble_vote', 'bollinger_breakout']) {
      const baseRun = runBacktest({ candles: full, strategyId });
      const modRun = runBacktest({ candles: modified, strategyId });
      const baseClosed = baseRun.trades.filter((t) => t.exitIndex < cut);
      const modClosed = modRun.trades.filter((t) => t.exitIndex < cut);
      assert.ok(baseClosed.length > 0, `${strategyId}: butuh trade sebelum cut`);
      assert.deepEqual(modClosed, baseClosed, strategyId);
    }
  });

  test('Seluruh strategi dapat dijalankan dengan pengaturan default', () => {
    const candles = generateSyntheticCandles({ bars: 700, seed: 64 });
    for (const id of ['ema_crossover', 'rsi_reversal', 'macd_momentum', 'bollinger_breakout', 'stochastic_cross', 'momentum_roc', 'multi_momentum', 'ensemble_vote']) {
      const result = runBacktest({ candles, strategyId: id, ...DEFAULT_PAPER_SETTINGS });
      assert.equal(result.strategy.id, id);
      assert.ok(result.metrics.totalTrades > 0, `${id} tanpa trade`);
      assert.ok(Number.isFinite(result.metrics.finalBalance));
      assert.ok(result.metrics.finalBalance > 0);
    }
  });

  test('Validasi input backtest', () => {
    const candles = generateSyntheticCandles({ bars: 200, seed: 1 });
    assert.throws(() => runBacktest({ candles: candles.slice(0, 1) }), /minimal 2 bar/);
    assert.throws(() => runBacktest({ candles: [candles[1], candles[0]] }), /terurut naik/);
    assert.throws(() => runBacktest({ candles, strategyId: 'tidak_ada' }), /tidak dikenal/);
    assert.throws(() => runBacktest({ candles, initialBalance: 0 }), /initialBalance/);
    assert.throws(() => runBacktest({ candles, feeRate: -0.1 }), /feeRate/);
    assert.throws(() => runBacktest({ candles, atrPeriod: 1.5 }), /atrPeriod/);
    const custom = runBacktest({ candles, strategyId: 'ema_crossover', strategyParams: { fast: 5, slow: 15 } });
    assert.equal(custom.strategy.params.fast, 5);
    assert.equal(custom.strategy.params.slow, 15);
    assert.equal(getStrategy('ema_crossover').id, 'ema_crossover');
  });
});
