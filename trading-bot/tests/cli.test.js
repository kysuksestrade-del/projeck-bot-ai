import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { generateSyntheticCandles, toCsvCandles } from '../src/data.js';
import { createBridgeSimServer } from '../src/mt5BridgeSim.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'src', 'cli.js');

function buildEnv(overrides = {}) {
  return {
    ...process.env,
    INITIAL_BALANCE: '10000',
    RISK_PER_TRADE_PCT: '1',
    ATR_STOP_MULTIPLE: '2',
    TAKE_PROFIT_RR: '2',
    FEE_RATE: '0.0002',
    SLIPPAGE_RATE: '0.0002',
    LIVE_TRADING_ENABLED: 'false',
    MT5_BRIDGE_URL: 'http://127.0.0.1:8787',
    MT5_BRIDGE_TOKEN: 'token-cli-uji',
    ...overrides,
  };
}

function runCli(args, envOverrides = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: buildEnv(envOverrides),
    encoding: 'utf8',
    timeout: 30_000,
  });
}

function runCliAsync(args, envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: ROOT, env: buildEnv(envOverrides) });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`CLI timeout: ${args.join(' ')}`));
    }, 30_000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

describe('CLI trading bot', () => {
  test('--help dan strategies menampilkan 8 strategi', () => {
    const help = runCli(['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /demo/);
    assert.match(help.stdout, /LIVE_TRADING_ENABLED=true/);

    const list = runCli(['strategies', '--json']);
    assert.equal(list.status, 0);
    const parsed = JSON.parse(list.stdout);
    assert.equal(parsed.strategies.length, 8);
    assert.ok(parsed.strategies.some((s) => s.id === 'multi_momentum'));
  });

  test('demo --strategy all --json: 8 hasil backtest deterministik', () => {
    const first = runCli(['demo', '--strategy', 'all', '--bars', '600', '--seed', '42', '--json']);
    assert.equal(first.status, 0, first.stderr);
    const parsed = JSON.parse(first.stdout);
    assert.equal(parsed.mode, 'demo-backtest');
    assert.equal(parsed.bars, 600);
    assert.equal(parsed.results.length, 8);
    assert.deepEqual(
      parsed.results.map((r) => r.id).sort(),
      ['bollinger_breakout', 'ema_crossover', 'ensemble_vote', 'macd_momentum', 'momentum_roc', 'multi_momentum', 'rsi_reversal', 'stochastic_cross'],
    );
    for (const row of parsed.results) {
      assert.ok(row.totalTrades >= 0);
      assert.ok(Number.isFinite(row.netProfitPct));
      assert.ok(row.finalBalance > 0);
      assert.equal('trades' in row, false);
    }

    const second = runCli(['demo', '--strategy', 'multi_momentum', '--bars', '600', '--seed', '42', '--json']);
    assert.equal(second.status, 0);
    const one = JSON.parse(second.stdout);
    assert.equal(one.results.length, 1);
    assert.equal(one.results[0].netProfitPct, parsed.results.find((r) => r.id === 'multi_momentum').netProfitPct);

    const withTrades = runCli(['demo', '--strategy', 'multi_momentum', '--bars', '600', '--seed', '42', '--json', '--trades']);
    const oneWithTrades = JSON.parse(withTrades.stdout);
    assert.ok(Array.isArray(oneWithTrades.results[0].trades));
    assert.equal(oneWithTrades.results[0].trades.length, oneWithTrades.results[0].totalTrades);
  });

  test('backtest dari CSV dan scan sinyal berjalan', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiwd-trading-cli-'));
    try {
      const csvPath = path.join(dir, 'candles.csv');
      const candles = generateSyntheticCandles({ bars: 500, seed: 42 });
      await fs.writeFile(csvPath, toCsvCandles(candles), 'utf8');

      const backtest = runCli(['backtest', '--file', csvPath, '--strategy', 'bollinger_breakout', '--json']);
      assert.equal(backtest.status, 0, backtest.stderr);
      const parsedBacktest = JSON.parse(backtest.stdout);
      assert.equal(parsedBacktest.mode, 'backtest');
      assert.equal(parsedBacktest.strategy.id, 'bollinger_breakout');
      assert.equal(parsedBacktest.metrics.bars, 500);
      assert.ok(parsedBacktest.metrics.totalTrades > 0);

      const scan = runCli(['scan', '--file', csvPath, '--strategy', 'all', '--json']);
      assert.equal(scan.status, 0, scan.stderr);
      const parsedScan = JSON.parse(scan.stdout);
      assert.equal(parsedScan.mode, 'scan');
      assert.equal(parsedScan.signals.length, 8);
      assert.ok(parsedScan.momentum.availableCount >= 2);
      assert.ok(Number.isFinite(parsedScan.lastCandle.close));
      for (const signal of parsedScan.signals) {
        assert.ok(['buy', 'sell', 'hold'].includes(signal.action));
        assert.ok(signal.confidence >= 0 && signal.confidence <= 1);
      }

      const human = runCli(['scan', '--synthetic', '--bars', '300']);
      assert.equal(human.status, 0);
      assert.match(human.stdout, /Momentum multi-timeframe/);
      assert.match(human.stdout, /Tidak ada order yang dikirim/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('backtest tanpa --file dan strategi tidak dikenal gagal dengan pesan jelas', () => {
    const noFile = runCli(['backtest', '--strategy', 'multi_momentum']);
    assert.equal(noFile.status, 1);
    assert.match(noFile.stderr, /memerlukan --file/);

    const badStrategy = runCli(['demo', '--strategy', 'tidak_ada']);
    assert.equal(badStrategy.status, 1);
    assert.match(badStrategy.stderr, /tidak dikenal/);

    const badParams = runCli(['demo', '--strategy', 'multi_momentum', '--params', '{bukan json']);
    assert.equal(badParams.status, 1);
    assert.match(badParams.stderr, /bukan JSON/);
  });

  test('paper replay bertahap, lanjut dari state, dan reset', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiwd-trading-paper-'));
    try {
      const statePath = path.join(dir, 'paper.json');
      const args = ['paper', '--synthetic', '--seed', '42', '--strategy', 'multi_momentum', '--window', '100', '--state', statePath, '--json'];

      const first = runCli([...args, '--bars', '300']);
      assert.equal(first.status, 0, first.stderr);
      const p1 = JSON.parse(first.stdout);
      assert.equal(p1.mode, 'paper');
      assert.equal(p1.ready, true);
      assert.equal(p1.processedBars, 300);
      assert.equal(p1.processedThisRun, 300);
      assert.ok(p1.finalizedTrades > 0);
      assert.ok(p1.newTrades.length >= 1);
      assert.equal(typeof p1.provisional, 'boolean');
      if (p1.provisional) assert.ok(p1.provisionalTrade);
      else assert.equal(p1.provisionalTrade, null);

      const second = runCli([...args, '--bars', '400']);
      assert.equal(second.status, 0, second.stderr);
      const p2 = JSON.parse(second.stdout);
      assert.equal(p2.processedBars, 400);
      assert.equal(p2.processedThisRun, 100);
      assert.ok(p2.finalizedTrades >= p1.finalizedTrades);
      assert.ok(p2.newTrades.length >= 1);
      assert.equal(p2.newTrades[0].id, p1.finalizedTrades + 1);

      const same = runCli([...args, '--bars', '400']);
      const p3 = JSON.parse(same.stdout);
      assert.equal(p3.processedThisRun, 0);
      assert.equal(p3.newTrades.length, 0);
      assert.equal(p3.finalizedTrades, p2.finalizedTrades);

      const mismatch = runCli([...args, '--bars', '400', '--strategy', 'ensemble_vote']);
      assert.equal(mismatch.status, 1);
      assert.match(mismatch.stderr, /strategi\/parameter berbeda/);

      const reset = runCli(['paper', '--synthetic', '--seed', '42', '--bars', '200', '--window', '100', '--state', statePath, '--strategy', 'ensemble_vote', '--reset', '--json']);
      assert.equal(reset.status, 0, reset.stderr);
      const p4 = JSON.parse(reset.stdout);
      assert.equal(p4.strategy, 'ensemble_vote');
      assert.equal(p4.processedBars, 200);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('live: terhubung ke simulator lokal, order diblokir saat live nonaktif, dikirim saat aktif', async (t) => {
    const token = 'sim-token-cli-rahasia';
    const server = createBridgeSimServer({ token });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const baseArgs = ['live', '--symbol', 'EURUSD', '--timeframe', 'M15', '--count', '600', '--strategy', 'macd_momentum', '--volume', '0.01', '--json'];

    const blocked = await runCliAsync([...baseArgs, '--execute'], { MT5_BRIDGE_URL: baseUrl, MT5_BRIDGE_TOKEN: token, LIVE_TRADING_ENABLED: 'false' });
    assert.equal(blocked.stdout.includes(token), false);
    const pBlocked = JSON.parse(blocked.stdout);
    assert.equal(pBlocked.mode, 'live');
    assert.equal(pBlocked.bridge.status, 'ok');
    assert.equal(pBlocked.bridge.tokenConfigured, true);
    assert.equal(pBlocked.candles, 600);
    assert.equal(pBlocked.bridge.baseUrl, baseUrl);
    assert.equal(pBlocked.signal.action, 'buy');
    assert.equal(pBlocked.order, null);
    assert.match(pBlocked.orderError, /diblokir/);
    assert.equal(blocked.status, 1);
    assert.equal(server.getOrders().length, 0);

    const allowed = await runCliAsync([...baseArgs, '--execute'], { MT5_BRIDGE_URL: baseUrl, MT5_BRIDGE_TOKEN: token, LIVE_TRADING_ENABLED: 'true' });
    assert.equal(allowed.status, 0, allowed.stderr);
    assert.equal(allowed.stdout.includes(token), false);
    assert.equal(allowed.stderr.includes(token), false);
    const pAllowed = JSON.parse(allowed.stdout);
    assert.equal(pAllowed.orderError, null);
    assert.equal(pAllowed.order.ok, true);
    assert.equal(pAllowed.order.dryRun, true);
    assert.match(pAllowed.order.orderId, /^sim-/);
    assert.equal(pAllowed.order.order.side, 'buy');
    assert.equal(pAllowed.order.order.symbol, 'EURUSD');
    assert.ok(pAllowed.order.order.sl < pAllowed.lastCandle.close);
    assert.ok(pAllowed.order.order.tp > pAllowed.lastCandle.close);
    assert.equal(server.getOrders().length, 1);

    const scanOnly = await runCliAsync(baseArgs, { MT5_BRIDGE_URL: baseUrl, MT5_BRIDGE_TOKEN: token, LIVE_TRADING_ENABLED: 'true' });
    assert.equal(scanOnly.status, 0, scanOnly.stderr);
    assert.equal(JSON.parse(scanOnly.stdout).order, null);
    assert.equal(server.getOrders().length, 1, 'tanpa --execute tidak boleh ada order');
  });

  test('live gagal jelas saat bridge tidak dapat dihubungi', () => {
    const result = runCli(['live', '--symbol', 'EURUSD', '--timeframe', 'M15', '--count', '100', '--strategy', 'multi_momentum'], {
      MT5_BRIDGE_URL: 'http://127.0.0.1:1',
      MT5_BRIDGE_TOKEN: 'token-uji',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Tidak dapat menghubungi bridge MT5/);
    assert.equal(result.stderr.includes('token-uji'), false);
  });
});
