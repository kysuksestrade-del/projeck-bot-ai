import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { generateSyntheticCandles, mulberry32, parseCsvCandles, toCsvCandles, validateCandles } from '../src/data.js';
import { describeConfig, getConfig, loadEnvFile, parseEnvContent } from '../src/config.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

describe('Data candle & konfigurasi', () => {
  test('Generator sintetis deterministik dan memenuhi validasi OHLC', () => {
    const a = generateSyntheticCandles({ bars: 120, seed: 99 });
    const b = generateSyntheticCandles({ bars: 120, seed: 99 });
    const c = generateSyntheticCandles({ bars: 120, seed: 100 });
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
    assert.equal(a.length, 120);
    assert.equal(validateCandles(a), true);
    for (let i = 1; i < a.length; i += 1) {
      assert.equal(a[i].time - a[i - 1].time, 15 * 60_000);
    }
    assert.throws(() => generateSyntheticCandles({ bars: 10 }), />= 50/);
  });

  test('validateCandles menolak data tidak konsisten', () => {
    const valid = generateSyntheticCandles({ bars: 50, seed: 5 }).slice(0, 3);
    assert.throws(() => validateCandles(valid.slice(0, 1)));
    assert.throws(() => validateCandles([{ ...valid[0], high: valid[0].low - 1 }, valid[1]]), /tidak konsisten/);
    assert.throws(() => validateCandles([valid[1], valid[0]]), /terurut naik/);
    assert.throws(() => validateCandles([{ ...valid[0], close: -1 }, valid[1]]));
    assert.throws(() => validateCandles([{ ...valid[0], open: NaN }, valid[1]]));
  });

  test('CSV: koma, titik koma, waktu ISO/epoch, dan error jelas', () => {
    const csv = [
      'time,open,high,low,close,volume',
      '2025-01-01T00:00:00Z,1.1,1.2,1.0,1.15,100',
      '2025-01-01T00:15:00Z,1.15,1.3,1.1,1.25,200',
    ].join('\n');
    const parsed = parseCsvCandles(csv);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].time, Date.UTC(2025, 0, 1));
    assert.equal(parsed[1].close, 1.25);

    const semi = 'date;open;high;low;close\n1735689600;10;12;9;11\n1735689660;11;13;10;12\n';
    const parsedSemi = parseCsvCandles(semi);
    assert.equal(parsedSemi[0].time, 1735689600000);
    assert.equal(parsedSemi[0].volume, 0);
    assert.equal(parsedSemi[1].close, 12);

    assert.throws(() => parseCsvCandles('time,open,high,low\n1,2,3,4\n'), /Header CSV wajib/);
    assert.throws(() => parseCsvCandles('time,open,high,low,close\n2025-01-01T00:00:00Z,1,2,0.5,abc\n'), /bukan angka/);
    assert.throws(() => parseCsvCandles('time,open,high,low,close\nbukan-waktu,1,2,0.5,1\n'), /tidak dapat diparse/);
    assert.throws(() => parseCsvCandles(''), /CSV kosong/);

    const roundTrip = parseCsvCandles(toCsvCandles(generateSyntheticCandles({ bars: 60, seed: 1 })));
    assert.equal(roundTrip.length, 60);
  });

  test('mulberry32 deterministik dan berada di [0,1)', () => {
    const r1 = mulberry32(123);
    const r2 = mulberry32(123);
    for (let i = 0; i < 20; i += 1) {
      const v = r1();
      assert.equal(v, r2());
      assert.ok(v >= 0 && v < 1);
    }
  });

  test('.env parser, loadEnvFile tidak menimpa env yang sudah ada, config aman', async () => {
    const parsed = parseEnvContent('# komentar\nexport A=1\nB="dua kata"\nC=\'tiga\'\nTANPA_SAMA_DENGAN\n=kosong\n');
    assert.deepEqual(parsed, { A: '1', B: 'dua kata', C: 'tiga' });

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiwd-trading-env-'));
    try {
      const envPath = path.join(dir, '.env');
      await fs.writeFile(envPath, 'MT5_BRIDGE_TOKEN=rahasia-lokal\nINITIAL_BALANCE=25000\n', 'utf8');
      const env = { MT5_BRIDGE_TOKEN: 'sudah-ada' };
      const result = loadEnvFile({ filePath: envPath, targetEnv: env });
      assert.equal(result.loaded, true);
      assert.equal(env.MT5_BRIDGE_TOKEN, 'sudah-ada');
      assert.equal(env.INITIAL_BALANCE, '25000');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }

    assert.equal(loadEnvFile({ filePath: path.join(os.tmpdir(), 'tidak-ada-xyz.env'), targetEnv: {} }).loaded, false);

    const config = getConfig({ INITIAL_BALANCE: '5000', RISK_PER_TRADE_PCT: 'abc', LIVE_TRADING_ENABLED: 'TRUE', MT5_BRIDGE_TOKEN: 'token-rahasia-uji' });
    assert.equal(config.initialBalance, 5000);
    assert.equal(config.riskPerTradePct, 1);
    assert.equal(config.liveTradingEnabled, true);
    const described = describeConfig(config);
    assert.equal(described.mt5BridgeTokenConfigured, true);
    assert.equal(JSON.stringify(described).includes('token-rahasia-uji'), false);
    assert.equal('mt5BridgeToken' in described, false);
    assert.equal(getConfig({}).liveTradingEnabled, false);
  });
});
