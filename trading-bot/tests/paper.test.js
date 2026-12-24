import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { generateSyntheticCandles } from '../src/data.js';
import { runBacktest } from '../src/backtest.js';
import {
  createPaperAccount,
  loadPaperAccount,
  replayPaperAccount,
  runPaperReplay,
  savePaperAccount,
} from '../src/paperAccount.js';

const SETTINGS = { initialBalance: 10_000, baseTimeframeMinutes: 15 };

describe('Paper trading replay persisten', () => {
  test('Replay bertahap: trade final bertambah, posisi terbuka tidak dihitung ganda', () => {
    const candles = generateSyntheticCandles({ bars: 700, seed: 42 });
    const account = createPaperAccount({ strategyId: 'multi_momentum', settings: SETTINGS });

    const first = replayPaperAccount({ account, newCandles: candles.slice(0, 400), minBars: 100 });
    assert.equal(first.ready, true);
    assert.equal(first.appended, 400);
    assert.equal(first.account.candles.length, 400);
    assert.equal(first.account.lastCandleTime, candles[399].time);
    assert.ok(first.newTrades.length > 0);
    assert.equal(first.newTrades.every((t) => t.exitReason !== 'end_of_data'), true);
    assert.equal(first.account.finalizedTradeCount, first.newTrades.length);
    assert.ok(first.account.metrics.finalBalance > 0);

    const second = replayPaperAccount({ account: first.account, newCandles: candles.slice(400, 600), minBars: 100 });
    assert.equal(second.ready, true);
    assert.equal(second.appended, 200);
    assert.equal(second.account.candles.length, 600);
    assert.equal(second.account.lastCandleTime, candles[599].time);
    assert.ok(second.newTrades.length > 0);
    assert.equal(second.newTrades[0].id, first.account.finalizedTradeCount + 1);

    const full = runBacktest({ candles: candles.slice(0, 600), strategyId: 'multi_momentum', ...SETTINGS });
    const expectedFinalized = full.trades.filter((t) => t.exitReason !== 'end_of_data');
    assert.deepEqual(second.account.trades, expectedFinalized);
    assert.equal(second.account.finalizedTradeCount, expectedFinalized.length);
    assert.equal(second.account.provisional, expectedFinalized.length !== full.trades.length);

    const third = replayPaperAccount({ account: second.account, newCandles: [], minBars: 100 });
    assert.equal(third.appended, 0);
    assert.equal(third.newTrades.length, 0);
    assert.equal(third.account.finalizedTradeCount, second.account.finalizedTradeCount);
    assert.deepEqual(third.account.metrics, second.account.metrics);
    // Input asli tidak termutasi.
    assert.equal(account.candles.length, 0);
  });

  test('Belum cukup bar: akun belum siap dan tidak menjalankan backtest', () => {
    const candles = generateSyntheticCandles({ bars: 80, seed: 1 });
    const outcome = replayPaperAccount({ account: createPaperAccount({}), newCandles: candles, minBars: 100 });
    assert.equal(outcome.ready, false);
    assert.equal(outcome.result, null);
    assert.equal(outcome.account.metrics, null);
    assert.equal(outcome.account.candles.length, 80);
    assert.equal(outcome.newTrades.length, 0);
  });

  test('Validasi urutan candle dan versi akun', () => {
    const candles = generateSyntheticCandles({ bars: 200, seed: 3 });
    const first = replayPaperAccount({ account: createPaperAccount({}), newCandles: candles.slice(0, 100), minBars: 50 });
    assert.throws(
      () => replayPaperAccount({ account: first.account, newCandles: [candles[99]], minBars: 50 }),
      /setelah candle terakhir/,
    );
    assert.throws(
      () => replayPaperAccount({ account: { version: 99 }, newCandles: [], minBars: 50 }),
      /tidak valid/,
    );
    assert.throws(
      () => replayPaperAccount({ account: first.account, newCandles: [candles[101], candles[100]], minBars: 50 }),
      /terurut naik/,
    );
  });

  test('Simpan/muat file akun, lanjutkan replay, deteksi file rusak', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiwd-paper-test-'));
    try {
      const statePath = path.join(dir, 'nested', 'account.json');
      const candles = generateSyntheticCandles({ bars: 800, seed: 42 });

      const first = await runPaperReplay({ filePath: statePath, candles: candles.slice(0, 500), strategyId: 'multi_momentum', settings: SETTINGS, minBars: 100 });
      assert.equal(first.appended, 500);
      assert.ok(first.newTrades.length > 0);
      const saved = await loadPaperAccount(statePath);
      assert.equal(saved.candles.length, 500);
      assert.equal(saved.strategyId, 'multi_momentum');
      assert.equal(saved.settings.initialBalance, 10_000);

      const same = await runPaperReplay({ filePath: statePath, candles: candles.slice(0, 500), strategyId: 'multi_momentum', settings: SETTINGS, minBars: 100 });
      assert.equal(same.appended, 0);
      assert.equal(same.newTrades.length, 0);

      const next = await runPaperReplay({ filePath: statePath, candles: candles.slice(0, 700), strategyId: 'multi_momentum', settings: SETTINGS, minBars: 100 });
      assert.equal(next.appended, 200);
      assert.equal(next.account.candles.length, 700);
      assert.equal(next.newTrades[0].id, first.account.finalizedTradeCount + 1);

      await assert.rejects(
        () => runPaperReplay({ filePath: statePath, candles, strategyId: 'ensemble_vote', settings: SETTINGS, minBars: 100 }),
        /strategi\/parameter berbeda/,
      );

      const reset = await runPaperReplay({ filePath: statePath, candles: candles.slice(0, 300), strategyId: 'ensemble_vote', settings: SETTINGS, minBars: 100, reset: true });
      assert.equal(reset.appended, 300);
      assert.equal(reset.account.strategyId, 'ensemble_vote');

      const corruptPath = path.join(dir, 'corrupt.json');
      await fs.writeFile(corruptPath, '{bukan json', 'utf8');
      await assert.rejects(() => loadPaperAccount(corruptPath), /rusak/);
      assert.equal(await loadPaperAccount(path.join(dir, 'tidak-ada.json')), null);

      await savePaperAccount(corruptPath, createPaperAccount({}));
      assert.equal((await loadPaperAccount(corruptPath)).version, 1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
