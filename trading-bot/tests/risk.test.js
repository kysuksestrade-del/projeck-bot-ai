import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildBracket, calculatePositionSize } from '../src/risk.js';

describe('Manajemen risiko & ukuran posisi', () => {
  test('Position size dibatasi risiko per trade dan max position', () => {
    const normal = calculatePositionSize({ balance: 10_000, entryPrice: 1.1, stopPrice: 1.08, riskPerTradePct: 1, maxPositionPct: 100 });
    // Risiko 1% = 100; jarak stop 0.02 -> qty 5000; notional 5500 <= 10000
    assert.ok(Math.abs(normal.quantity - 5000) < 1e-9);
    assert.ok(Math.abs(normal.notional - 5500) < 1e-9);
    assert.equal(normal.riskAmount, 100);
    assert.equal(normal.cappedByMaxPosition, false);

    const capped = calculatePositionSize({ balance: 10_000, entryPrice: 1.1, stopPrice: 1.09, riskPerTradePct: 1, maxPositionPct: 50 });
    // Jarak stop 0.01 -> raw qty 10000 (notional 11000) > max notional 5000 -> qty 5000/1.1
    assert.equal(capped.cappedByMaxPosition, true);
    assert.ok(Math.abs(capped.notional - 5000) < 1e-6);
    assert.ok(Math.abs(capped.quantity - 5000 / 1.1) < 1e-9);
  });

  test('Bracket long/short simetris berbasis ATR dan RR', () => {
    const long = buildBracket({ side: 'long', entryPrice: 1.1, atrValue: 0.01, atrStopMultiple: 2, takeProfitRR: 2 });
    assert.ok(Math.abs(long.stopLoss - 1.08) < 1e-12);
    assert.ok(Math.abs(long.takeProfit - 1.14) < 1e-12);
    assert.equal(long.riskReward, 2);

    const short = buildBracket({ side: 'short', entryPrice: 1.1, atrValue: 0.01, atrStopMultiple: 1.5, takeProfitRR: 1.5 });
    assert.ok(Math.abs(short.stopLoss - 1.115) < 1e-12);
    assert.ok(Math.abs(short.takeProfit - 1.0775) < 1e-12);
  });

  test('Input tidak valid ditolak dengan error jelas', () => {
    assert.throws(() => calculatePositionSize({ balance: 0, entryPrice: 1, stopPrice: 0.9 }));
    assert.throws(() => calculatePositionSize({ balance: 1000, entryPrice: -1, stopPrice: 0.9 }));
    assert.throws(() => calculatePositionSize({ balance: 1000, entryPrice: 1, stopPrice: 1 }));
    assert.throws(() => calculatePositionSize({ balance: 1000, entryPrice: 1, stopPrice: 0.9, riskPerTradePct: 0 }));
    assert.throws(() => calculatePositionSize({ balance: 1000, entryPrice: 1, stopPrice: 0.9, maxPositionPct: 101 }));
    assert.throws(() => calculatePositionSize({ balance: NaN, entryPrice: 1, stopPrice: 0.9 }));

    assert.throws(() => buildBracket({ side: 'hold', entryPrice: 1, atrValue: 0.01 }));
    assert.throws(() => buildBracket({ side: 'long', entryPrice: 1, atrValue: 0 }));
    assert.throws(() => buildBracket({ side: 'long', entryPrice: 1, atrValue: 0.01, takeProfitRR: 0 }));
    assert.throws(() => buildBracket({ side: 'long', entryPrice: 0.001, atrValue: 0.01 }));
  });
});
