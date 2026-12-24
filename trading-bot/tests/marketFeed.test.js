import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  MARKET_PROVIDERS,
  MARKET_SYMBOLS,
  MARKET_TIMEFRAMES,
  getMarketSymbol,
  buildMarketRequest,
  parseYahooChart,
  parseTwelveData,
  parseMarketResponse,
} from '../src/marketFeed.js';
import { validateCandles } from '../src/dataCore.js';

const BASE_15M = Date.UTC(2026, 0, 5, 0, 0, 0); // Senin, 00:00 UTC (aligned 4h)

function yahooPayload({ bars = 90, intervalMs = 15 * 60_000, nowMs, includeForming = true } = {}) {
  const timestamps = [];
  const open = [];
  const high = [];
  const low = [];
  const close = [];
  const volume = [];
  for (let i = 0; i < bars; i += 1) {
    const t = BASE_15M + i * intervalMs;
    const o = 1.1 + i * 0.0002;
    const c = o + 0.0001;
    timestamps.push(Math.floor(t / 1000));
    open.push(o);
    high.push(c + 0.0005);
    low.push(o - 0.0005);
    if (i % 15 === 14) {
      close.push(null); // bar hilang dari provider harus dilewati
      volume.push(null);
    } else {
      close.push(c);
      volume.push(100 + i);
    }
  }
  if (includeForming && nowMs) {
    // Candle berjalan: timestamp awal bucket + bar "live" ber-timestamp waktu sekarang.
    const liveStart = BASE_15M + bars * intervalMs;
    timestamps.push(Math.floor(liveStart / 1000));
    open.push(1.5); high.push(1.6); low.push(1.4); close.push(1.55); volume.push(1);
    timestamps.push(Math.floor((nowMs - 1000) / 1000));
    open.push(1.55); high.push(1.6); low.push(1.5); close.push(1.58); volume.push(2);
  }
  return {
    chart: {
      result: [
        {
          meta: {
            symbol: 'EURUSD=X',
            exchangeName: 'CCY',
            instrumentType: 'CURRENCY',
            currency: 'USD',
            exchangeTimezoneName: 'Europe/London',
            regularMarketPrice: 1.2345,
            regularMarketTime: Math.floor((nowMs || BASE_15M) / 1000),
          },
          timestamp: timestamps,
          indicators: { quote: [{ open, high, low, close, volume }] },
        },
      ],
      error: null,
    },
  };
}

function twelvePayload({ bars = 90, intervalMs = 15 * 60_000, nowMs } = {}) {
  const values = [];
  for (let i = 0; i < bars; i += 1) {
    const t = BASE_15M + i * intervalMs;
    const o = 1.2 + i * 0.0001;
    const c = o + 0.00005;
    const d = new Date(t);
    const pad = (n) => String(n).padStart(2, '0');
    const dt = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    values.push({ datetime: dt, open: String(o), high: String(c + 0.0002), low: String(o - 0.0002), close: String(c) });
  }
  // Twelve Data mengirim terbaru lebih dulu; tambahkan candle berjalan di depan.
  if (nowMs) {
    const start = BASE_15M + bars * intervalMs;
    const d = new Date(start);
    const pad = (n) => String(n).padStart(2, '0');
    const dt = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    values.unshift({ datetime: dt, open: '1.9', high: '1.95', low: '1.85', close: '1.92', volume: '10' });
  }
  values.reverse();
  return {
    meta: { symbol: 'EUR/USD', interval: '15min', currency_base: 'Euro', currency_quote: 'US Dollar', type: 'Physical Currency' },
    values,
    status: 'ok',
  };
}

describe('Feed data pasar (Yahoo Finance & Twelve Data)', () => {
  test('Daftar simbol Forex + Komoditas dan provider', () => {
    assert.equal(Object.keys(MARKET_PROVIDERS).length, 2);
    assert.equal(MARKET_PROVIDERS.yahoo.requiresKey, false);
    assert.equal(MARKET_PROVIDERS.twelvedata.requiresKey, true);
    const groups = new Set(MARKET_SYMBOLS.map((s) => s.group));
    assert.ok(groups.has('Forex'));
    assert.ok(groups.has('Komoditas'));
    const xau = getMarketSymbol('xauusd');
    assert.equal(xau.id, 'XAUUSD');
    assert.equal(xau.yahoo, 'GC=F');
    assert.equal(xau.twelve, 'XAU/USD');
    assert.equal(getMarketSymbol('EURUSD').yahoo, 'EURUSD=X');
    assert.equal(MARKET_TIMEFRAMES.includes(15), true);
    assert.throws(() => getMarketSymbol('TIDAKADA'), /tidak didukung/);
  });

  test('buildMarketRequest memetakan provider/simbol/timeframe (termasuk resample Yahoo 30m & 4h)', () => {
    const y15 = buildMarketRequest({ provider: 'yahoo', symbolId: 'EURUSD', timeframeMinutes: 15 });
    assert.equal(y15.provider, 'yahoo');
    assert.equal(y15.symbol, 'EURUSD=X');
    assert.equal(y15.interval, '15m');
    assert.equal(y15.resampleFromMinutes, 0);

    const y30 = buildMarketRequest({ provider: 'yahoo', symbolId: 'EURUSD', timeframeMinutes: 30 });
    assert.equal(y30.interval, '15m');
    assert.equal(y30.resampleFromMinutes, 15);

    const y4h = buildMarketRequest({ provider: 'yahoo', symbolId: 'XAUUSD', timeframeMinutes: 240 });
    assert.equal(y4h.symbol, 'GC=F');
    assert.equal(y4h.interval, '1h');
    assert.equal(y4h.resampleFromMinutes, 60);

    const t4h = buildMarketRequest({ provider: 'twelvedata', symbolId: 'XAUUSD', timeframeMinutes: 240 });
    assert.equal(t4h.symbol, 'XAU/USD');
    assert.equal(t4h.interval, '4h');
    assert.equal(t4h.resampleFromMinutes, 0);

    const t1d = buildMarketRequest({ provider: 'TweLveData', symbolId: 'WTIUSD', timeframeMinutes: 1440 });
    assert.equal(t1d.interval, '1day');
    assert.equal(t1d.symbol, 'WTI/USD');

    assert.throws(() => buildMarketRequest({ provider: 'binance', symbolId: 'EURUSD', timeframeMinutes: 15 }), /Provider data tidak didukung/);
    assert.throws(() => buildMarketRequest({ provider: 'yahoo', symbolId: 'EURUSD', timeframeMinutes: 7 }), /Timeframe/);
    assert.throws(() => buildMarketRequest({ provider: 'yahoo', symbolId: 'NOPE', timeframeMinutes: 15 }), /tidak didukung/);
  });

  test('parseYahooChart: buang bar null & candle berjalan, urut naik, OHLC valid, quote live', () => {
    const bars = 90;
    const nowMs = BASE_15M + bars * 15 * 60_000 + 60_000;
    const payload = yahooPayload({ bars, nowMs });
    const parsed = parseYahooChart(payload, { timeframeMinutes: 15, nowMs });
    const expectedClosed = bars - Math.floor(bars / 15); // 6 bar null
    assert.equal(parsed.candles.length, expectedClosed);
    assert.equal(parsed.provider, 'yahoo');
    assert.equal(parsed.candles[0].time, BASE_15M);
    assert.ok(parsed.candles.every((c) => c.time + 15 * 60_000 <= nowMs));
    assert.ok(parsed.candles.every((c, i, arr) => i === 0 || c.time > arr[i - 1].time));
    assert.equal(parsed.candles.some((c) => c.close === 1.55 || c.close === 1.58), false, 'candle berjalan tidak boleh masuk');
    assert.equal(validateCandles(parsed.candles), true);
    assert.equal(parsed.quote.price, 1.2345);
    assert.equal(parsed.quote.source, 'regularMarket');
    assert.equal(parsed.quote.time, Math.floor(nowMs / 1000) * 1000);
    assert.equal(parsed.meta.symbol, 'EURUSD=X');
    assert.equal(parsed.meta.exchange, 'CCY');
  });

  test('parseYahooChart: resample 30m dari 15m dan 4h dari 1h, hanya bucket yang sudah close', () => {
    const bars = 48;
    const hourMs = 60 * 60_000;
    const nowMs = BASE_15M + bars * hourMs + 30_000;
    const payload = yahooPayload({ bars, intervalMs: 15 * 60_000, nowMs, includeForming: false });
    // 48 bar 15m = 12 jam; minta 30m -> 24 bucket, semuanya close.
    const p30 = parseYahooChart(payload, { timeframeMinutes: 30, nowMs: BASE_15M + bars * 15 * 60_000 + 30_000 });
    assert.equal(p30.candles.length, 24);
    assert.ok(p30.candles.every((c) => c.time % (30 * 60_000) === 0));
    assert.equal(validateCandles(p30.candles), true);

    const payload1h = yahooPayload({ bars, intervalMs: hourMs, nowMs, includeForming: false });
    const p4h = parseYahooChart(payload1h, { timeframeMinutes: 240, nowMs });
    assert.equal(p4h.candles.length, 12);
    assert.ok(p4h.candles.every((c) => c.time % (240 * 60_000) === 0));
    assert.equal(p4h.candles[0].time, BASE_15M);
    assert.equal(p4h.candles[p4h.candles.length - 1].time, BASE_15M + 44 * hourMs);
    assert.equal(validateCandles(p4h.candles), true);
  });

  test('parseYahooChart: error/provider & data kurang menghasilkan pesan aman', () => {
    const nowMs = BASE_15M + 24 * 60 * 60_000;
    assert.throws(() => parseYahooChart({ chart: { result: null, error: { code: 'Not Found', description: 'No data' } } }, { nowMs }), /Simbol tidak ditemukan di Yahoo Finance/);
    assert.throws(() => parseYahooChart({ chart: { result: [], error: null } }, { nowMs }), /tidak mengembalikan data/);
    assert.throws(() => parseYahooChart(null, { nowMs }), /tidak valid/);
    const onlyForming = yahooPayload({ bars: 0, nowMs, includeForming: true });
    assert.throws(() => parseYahooChart(onlyForming, { timeframeMinutes: 15, nowMs }), /belum cukup/);
    const tooFew = yahooPayload({ bars: 5, nowMs: BASE_15M + 5 * 15 * 60_000 + 60_000, includeForming: false });
    assert.throws(() => parseYahooChart(tooFew, { timeframeMinutes: 15, nowMs: BASE_15M + 5 * 15 * 60_000 + 60_000, minBars: 10 }), /minimal 10/);
  });

  test('parseTwelveData: urutan terbaru-dulu dibalik, candle berjalan dibuang, quote dari harga terakhir mentah', () => {
    const bars = 90;
    const nowMs = BASE_15M + bars * 15 * 60_000 + 5 * 60_000;
    const payload = twelvePayload({ bars, nowMs });
    const parsed = parseTwelveData(payload, { timeframeMinutes: 15, nowMs });
    assert.equal(parsed.provider, 'twelvedata');
    assert.equal(parsed.candles.length, bars);
    assert.equal(parsed.candles[0].time, BASE_15M);
    assert.ok(parsed.candles.every((c, i, arr) => i === 0 || c.time > arr[i - 1].time));
    assert.ok(parsed.candles.every((c) => c.time + 15 * 60_000 <= nowMs));
    assert.equal(validateCandles(parsed.candles), true);
    // Quote indikatif berasal dari candle terbaru (masih berjalan) sebelum difilter.
    assert.equal(parsed.quote.price, 1.92);
    assert.equal(parsed.quote.time, BASE_15M + bars * 15 * 60_000);
    assert.equal(parsed.quote.source, 'lastCandle');
    assert.equal(parsed.meta.symbol, 'EUR/USD');
    assert.equal(parsed.meta.currency, 'US Dollar');
  });

  test('parseTwelveData: daily UTC dan error 401/429 tanpa membocorkan pesan mentah/API key', () => {
    const daily = {
      meta: { symbol: 'XAU/USD', interval: '1day' },
      values: [
        { datetime: '2026-01-07', open: '2600', high: '2650', low: '2590', close: '2630' },
        { datetime: '2026-01-06', open: '2580', high: '2610', low: '2570', close: '2600' },
        { datetime: '2026-01-08', open: '2630', high: '2660', low: '2620', close: '2640' },
      ],
      status: 'ok',
    };
    const nowMs = Date.UTC(2026, 0, 9, 0, 0, 0);
    const parsed = parseTwelveData(daily, { timeframeMinutes: 1440, nowMs });
    assert.equal(parsed.candles.length, 3);
    assert.equal(parsed.candles[0].time, Date.UTC(2026, 0, 6));
    assert.equal(parsed.candles[2].time, Date.UTC(2026, 0, 8));
    assert.equal(parsed.quote.time, Date.UTC(2026, 0, 8));

    const secret = 'RAHASIA-API-KEY-12345';
    for (const [code, pattern] of [[401, /API key Twelve Data ditolak/], [429, /Batas permintaan Twelve Data/], [404, /Simbol tidak ditemukan/]]) {
      let message = '';
      try {
        parseTwelveData({ status: 'error', code, message: `raw error ${secret} apikey=${secret}` }, { timeframeMinutes: 15, nowMs });
      } catch (err) {
        message = err.message;
      }
      assert.match(message, pattern);
      assert.equal(message.includes(secret), false, 'pesan mentah provider tidak boleh diteruskan');
    }
    assert.throws(() => parseTwelveData({ status: 'ok', values: [] }, { timeframeMinutes: 15, nowMs }), /tidak mengembalikan candle/);
  });

  test('parseMarketResponse menerima string JSON dan menolak JSON/provider tidak valid', () => {
    const bars = 30;
    const nowMs = BASE_15M + bars * 15 * 60_000 + 60_000;
    const payload = yahooPayload({ bars, nowMs, includeForming: false });
    const parsed = parseMarketResponse('yahoo', JSON.stringify(payload), { timeframeMinutes: 15, nowMs });
    assert.equal(parsed.candles.length, bars - 2);
    assert.equal(validateCandles(parsed.candles), true);

    assert.throws(() => parseMarketResponse('yahoo', '{bukan json', { timeframeMinutes: 15, nowMs }), /bukan JSON/);
    assert.throws(() => parseMarketResponse('unknown', {}, { timeframeMinutes: 15, nowMs }), /tidak didukung/);
    assert.throws(() => parseMarketResponse('yahoo', '', { timeframeMinutes: 15, nowMs }), /bukan JSON/);
  });
});
