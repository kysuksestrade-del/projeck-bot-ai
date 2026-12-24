import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Mt5BridgeClient, normalizeBridgeCandles, validateBridgeUrl } from '../src/mt5Bridge.js';
import { createBridgeSimServer } from '../src/mt5BridgeSim.js';
import { generateSyntheticCandles, validateCandles } from '../src/data.js';

const TOKEN = 'token-uji-rahasia-jangan-bocor';

function fakeFetch(response, calls) {
  return async (url, options) => {
    calls.push({ url: String(url), options });
    if (response instanceof Error) throw response;
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: async () => response.body,
    };
  };
}

describe('Klien bridge MT5 lokal & guard keamanan', () => {
  test('validateBridgeUrl hanya mengizinkan host lokal tanpa kredensial', () => {
    assert.equal(validateBridgeUrl('http://127.0.0.1:8787').origin, 'http://127.0.0.1:8787');
    assert.equal(validateBridgeUrl('https://localhost:8787/bridge').origin, 'https://localhost:8787');
    assert.equal(validateBridgeUrl('http://[::1]:8787').hostname, '[::1]');
    assert.throws(() => validateBridgeUrl('http://example.com:8787'), /host lokal/);
    assert.throws(() => validateBridgeUrl('http://127.0.0.1.evil.test:8787'), /host lokal/);
    assert.throws(() => validateBridgeUrl('ftp://127.0.0.1:8787'), /http atau https/);
    assert.throws(() => validateBridgeUrl('http://user:pass@127.0.0.1:8787'), /username\/password/);
    assert.throws(() => validateBridgeUrl('bukan url'), /tidak valid/);
  });

  test('normalizeBridgeCandles mengonversi angka dan memvalidasi OHLC', () => {
    const base = generateSyntheticCandles({ bars: 60, seed: 3 }).slice(0, 3);
    const converted = normalizeBridgeCandles(
      base.map((c) => ({ time: String(c.time), open: String(c.open), high: String(c.high), low: String(c.low), close: String(c.close), volume: String(c.volume) })),
    );
    assert.equal(converted[0].time, base[0].time);
    assert.equal(typeof converted[0].open, 'number');
    assert.equal(validateCandles(converted), true);
    assert.throws(() => normalizeBridgeCandles([{ time: 1, open: 10, high: 5, low: 1, close: 10 }, { time: 2, open: 1, high: 2, low: 0.5, close: 1.5 }]));
    assert.throws(() => normalizeBridgeCandles('bukan array'), /bukan array|array|berbentuk/);
  });

  test('getCandles mengirim token di header, bukan di URL/body; error tidak membocorkan token', async () => {
    const candles = generateSyntheticCandles({ bars: 60, seed: 4 });
    const calls = [];
    const client = new Mt5BridgeClient({
      baseUrl: 'http://127.0.0.1:8787',
      token: TOKEN,
      liveTradingEnabled: false,
      fetchImpl: fakeFetch({ body: { candles } }, calls),
    });
    assert.deepEqual(client.describe(), { baseUrl: 'http://127.0.0.1:8787', tokenConfigured: true, liveTradingEnabled: false });
    assert.equal(JSON.stringify(client.describe()).includes(TOKEN), false);

    const result = await client.getCandles({ symbol: 'EURUSD', timeframe: 'm15', count: 60 });
    assert.equal(result.length, 60);
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.equal(call.options.method, 'GET');
    assert.equal(call.options.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(call.url.includes(TOKEN), false);
    assert.equal(String(call.options.body ?? '').includes(TOKEN), false);
    assert.match(call.url, /symbol=EURUSD/);
    assert.match(call.url, /timeframe=M15/);
    assert.match(call.url, /count=60/);

    const errorCalls = [];
    const failing = new Mt5BridgeClient({
      baseUrl: 'http://127.0.0.1:8787',
      token: TOKEN,
      fetchImpl: fakeFetch({ ok: false, status: 401, body: { error: 'Token bridge tidak valid.' } }, errorCalls),
    });
    await assert.rejects(
      () => failing.getAccount(),
      (error) => {
        assert.match(error.message, /HTTP 401/);
        assert.equal(error.message.includes(TOKEN), false);
        return true;
      },
    );

    const networkFail = new Mt5BridgeClient({
      baseUrl: 'http://127.0.0.1:8787',
      token: TOKEN,
      fetchImpl: fakeFetch(new Error(`boom ${TOKEN}`), []),
    });
    await assert.rejects(
      () => networkFail.getAccount(),
      (error) => {
        assert.match(error.message, /Tidak dapat menghubungi bridge MT5/);
        assert.equal(error.message.includes(TOKEN), false);
        return true;
      },
    );

    const noToken = new Mt5BridgeClient({ baseUrl: 'http://127.0.0.1:8787', token: '' });
    await assert.rejects(() => noToken.getAccount(), /MT5_BRIDGE_TOKEN belum diisi/);
    noToken.liveTradingEnabled = true;
    await assert.rejects(() => noToken.placeOrder({ symbol: 'EURUSD', side: 'buy', volume: 0.01 }), /MT5_BRIDGE_TOKEN belum diisi/);
  });

  test('placeOrder diblokir saat live tidak aktif dan memvalidasi input saat aktif', async () => {
    const calls = [];
    const blocked = new Mt5BridgeClient({
      baseUrl: 'http://127.0.0.1:8787',
      token: TOKEN,
      liveTradingEnabled: false,
      fetchImpl: fakeFetch({ body: { ok: true } }, calls),
    });
    await assert.rejects(() => blocked.placeOrder({ symbol: 'EURUSD', side: 'buy', volume: 0.01 }), /diblokir/);
    assert.equal(calls.length, 0, 'fetch tidak boleh dipanggil saat live diblokir');

    const enabled = new Mt5BridgeClient({
      baseUrl: 'http://127.0.0.1:8787',
      token: TOKEN,
      liveTradingEnabled: true,
      fetchImpl: fakeFetch({ status: 201, body: { ok: true, orderId: 'sim-1' } }, calls),
    });
    await assert.rejects(() => enabled.placeOrder({ symbol: 'EURUSD', side: 'hold', volume: 0.01 }), /side order/);
    await assert.rejects(() => enabled.placeOrder({ symbol: 'EURUSD', side: 'buy', volume: 0 }), /volume order/);
    await assert.rejects(() => enabled.placeOrder({ symbol: 'EURUSD', side: 'buy', volume: 101 }), /volume order/);
    await assert.rejects(() => enabled.placeOrder({ symbol: 'EUR; DROP', side: 'buy', volume: 0.01 }), /Symbol/);
    await assert.rejects(() => enabled.placeOrder({ symbol: 'EURUSD', side: 'buy', volume: 0.01, sl: -1 }), /sl harus/);
    assert.equal(calls.length, 0);

    const response = await enabled.placeOrder({
      symbol: 'EURUSD',
      side: 'buy',
      volume: 0.01,
      sl: 1.08,
      tp: 1.14,
      comment: 'aiwd\nmulti\tmomentum',
      magic: 20261224,
    });
    assert.equal(response.orderId, 'sim-1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.headers.Authorization, `Bearer ${TOKEN}`);
    const body = JSON.parse(calls[0].options.body);
    assert.deepEqual(body, { symbol: 'EURUSD', side: 'buy', volume: 0.01, sl: 1.08, tp: 1.14, comment: 'aiwd multi momentum', magic: 20261224 });
    assert.equal(calls[0].options.body.includes(TOKEN), false);
  });

  test('Integrasi simulator lokal: auth, candle, akun, order dry-run, validasi body', async (t) => {
    const server = createBridgeSimServer({ token: TOKEN });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const anonHealth = await fetch(`${baseUrl}/health`);
    assert.equal(anonHealth.status, 200);
    assert.deepEqual(await anonHealth.json(), { status: 'ok', service: 'mt5-bridge-sim', dryRun: true });

    const noAuth = await fetch(`${baseUrl}/account`);
    assert.equal(noAuth.status, 401);
    const wrongAuth = await fetch(`${baseUrl}/account`, { headers: { Authorization: 'Bearer token-salah' } });
    assert.equal(wrongAuth.status, 401);
    assert.equal((await wrongAuth.text()).includes(TOKEN), false);

    const client = new Mt5BridgeClient({ baseUrl, token: TOKEN, liveTradingEnabled: true });
    assert.equal((await client.health()).status, 'ok');
    const candles = await client.getCandles({ symbol: 'EURUSD', timeframe: 'M15', count: 120 });
    assert.equal(candles.length, 120);
    assert.equal(validateCandles(candles), true);
    const account = await client.getAccount();
    assert.equal(account.simulated, true);
    assert.equal(account.balance, 10_000);

    const order = await client.placeOrder({ symbol: 'EURUSD', side: 'sell', volume: 0.02, sl: 1.2, tp: 1.0, comment: 'uji' });
    assert.equal(order.ok, true);
    assert.equal(order.dryRun, true);
    assert.match(order.orderId, /^sim-/);
    assert.equal(server.getOrders().length, 1);
    assert.equal(server.getOrders()[0].side, 'sell');

    const invalidJson = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: '{rusak',
    });
    assert.equal(invalidJson.status, 400);

    const invalidOrder = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'EURUSD', side: 'buy', volume: -5 }),
    });
    assert.equal(invalidOrder.status, 422);

    const hugeBody = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'EURUSD', side: 'buy', volume: 1, comment: 'x'.repeat(20_000) }),
    });
    assert.equal(hugeBody.status, 400);

    const notFound = await fetch(`${baseUrl}/tidak-ada`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    assert.equal(notFound.status, 404);

    assert.throws(() => createBridgeSimServer({ token: '' }), /Token simulator/);
  });
});
