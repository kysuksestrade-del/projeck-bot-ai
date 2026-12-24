/**
 * Feed data pasar murni JavaScript (tanpa modul Node.js) untuk APK Android.
 * Modul ini TIDAK melakukan request jaringan sendiri: hanya memetakan simbol/
 * timeframe ke request aman, lalu mem-parse & memvalidasi respons provider
 * (Yahoo Finance dan Twelve Data) yang diambil oleh bridge native MainActivity.
 *
 * Prinsip:
 * - Hanya candle yang sudah close yang dipakai untuk backtest/scan/paper.
 * - Error provider tidak pernah memuat API key atau pesan mentah provider.
 * - Semua output lolos validasi dasar candle (terurut naik, OHLC konsisten).
 */

import { resampleCandles } from './resample.js';

export const MARKET_PROVIDERS = Object.freeze({
  yahoo: Object.freeze({
    id: 'yahoo',
    label: 'Yahoo Finance',
    requiresKey: false,
    note: 'Tanpa API key. Endpoint publik tidak resmi; data bisa delay dan tunduk pada rate limit.',
  }),
  twelvedata: Object.freeze({
    id: 'twelvedata',
    label: 'Twelve Data',
    requiresKey: true,
    note: 'Butuh API key milik Anda. API key disimpan lokal di perangkat dan tidak pernah ditampilkan/di-log.',
  }),
});

export const MARKET_TIMEFRAMES = Object.freeze([1, 5, 15, 30, 60, 240, 1440]);

export const MARKET_SYMBOLS = Object.freeze([
  Object.freeze({ id: 'EURUSD', label: 'EUR/USD', group: 'Forex', yahoo: 'EURUSD=X', twelve: 'EUR/USD' }),
  Object.freeze({ id: 'GBPUSD', label: 'GBP/USD', group: 'Forex', yahoo: 'GBPUSD=X', twelve: 'GBP/USD' }),
  Object.freeze({ id: 'USDJPY', label: 'USD/JPY', group: 'Forex', yahoo: 'USDJPY=X', twelve: 'USD/JPY' }),
  Object.freeze({ id: 'AUDUSD', label: 'AUD/USD', group: 'Forex', yahoo: 'AUDUSD=X', twelve: 'AUD/USD' }),
  Object.freeze({ id: 'USDCAD', label: 'USD/CAD', group: 'Forex', yahoo: 'USDCAD=X', twelve: 'USD/CAD' }),
  Object.freeze({ id: 'USDCHF', label: 'USD/CHF', group: 'Forex', yahoo: 'USDCHF=X', twelve: 'USD/CHF' }),
  Object.freeze({ id: 'NZDUSD', label: 'NZD/USD', group: 'Forex', yahoo: 'NZDUSD=X', twelve: 'NZD/USD' }),
  Object.freeze({ id: 'EURJPY', label: 'EUR/JPY', group: 'Forex', yahoo: 'EURJPY=X', twelve: 'EUR/JPY' }),
  Object.freeze({ id: 'EURGBP', label: 'EUR/GBP', group: 'Forex', yahoo: 'EURGBP=X', twelve: 'EUR/GBP' }),
  Object.freeze({ id: 'XAUUSD', label: 'Emas (XAU/USD)', group: 'Komoditas', yahoo: 'GC=F', twelve: 'XAU/USD', note: 'Yahoo: futures emas GC=F' }),
  Object.freeze({ id: 'XAGUSD', label: 'Perak (XAG/USD)', group: 'Komoditas', yahoo: 'SI=F', twelve: 'XAG/USD', note: 'Yahoo: futures perak SI=F' }),
  Object.freeze({ id: 'WTIUSD', label: 'Minyak WTI', group: 'Komoditas', yahoo: 'CL=F', twelve: 'WTI/USD', note: 'Yahoo: futures WTI CL=F' }),
]);

// Yahoo tidak lagi mendukung interval 30m secara langsung dan tidak punya 4h;
// 30m diambil dari 15m lalu di-resample 2x, 4h dari 1h lalu di-resample 4x.
const YAHOO_TIMEFRAMES = Object.freeze({
  1: Object.freeze({ interval: '1m', baseMinutes: 1 }),
  5: Object.freeze({ interval: '5m', baseMinutes: 5 }),
  15: Object.freeze({ interval: '15m', baseMinutes: 15 }),
  30: Object.freeze({ interval: '15m', baseMinutes: 15 }),
  60: Object.freeze({ interval: '1h', baseMinutes: 60 }),
  240: Object.freeze({ interval: '1h', baseMinutes: 60 }),
  1440: Object.freeze({ interval: '1d', baseMinutes: 1440 }),
});

const TWELVE_INTERVALS = Object.freeze({
  1: '1min',
  5: '5min',
  15: '15min',
  30: '30min',
  60: '1h',
  240: '4h',
  1440: '1day',
});

export function getMarketSymbol(symbolId) {
  const id = String(symbolId || '').trim().toUpperCase();
  for (let i = 0; i < MARKET_SYMBOLS.length; i += 1) {
    if (MARKET_SYMBOLS[i].id === id) return MARKET_SYMBOLS[i];
  }
  throw new Error(`Simbol "${symbolId}" tidak didukung.`);
}

export function buildMarketRequest({ provider, symbolId, timeframeMinutes } = {}) {
  const prov = String(provider || '').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MARKET_PROVIDERS, prov)) {
    throw new Error('Provider data tidak didukung. Pilihan: yahoo, twelvedata.');
  }
  const sym = getMarketSymbol(symbolId);
  const tf = Number(timeframeMinutes);
  if (!Number.isInteger(tf) || MARKET_TIMEFRAMES.indexOf(tf) === -1) {
    throw new Error(`Timeframe ${timeframeMinutes} menit tidak didukung untuk data pasar.`);
  }
  if (prov === 'yahoo') {
    const spec = YAHOO_TIMEFRAMES[tf];
    return {
      provider: 'yahoo',
      symbol: sym.yahoo,
      interval: spec.interval,
      timeframeMinutes: tf,
      resampleFromMinutes: spec.baseMinutes === tf ? 0 : spec.baseMinutes,
    };
  }
  return {
    provider: 'twelvedata',
    symbol: sym.twelve,
    interval: TWELVE_INTERVALS[tf],
    timeframeMinutes: tf,
    resampleFromMinutes: 0,
  };
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return NaN;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function positiveNumber(value) {
  const n = finiteNumber(value);
  return n > 0 ? n : NaN;
}

function toMillis(value) {
  const n = finiteNumber(value);
  if (!(n > 0)) return NaN;
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

function safeShort(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.slice(0, 64);
}

function normalizeRows(rawRows) {
  const byTime = {};
  let valid = 0;
  for (let i = 0; i < rawRows.length; i += 1) {
    const row = rawRows[i];
    if (!row) continue;
    const time = row.time;
    const open = positiveNumber(row.open);
    const high = positiveNumber(row.high);
    const low = positiveNumber(row.low);
    const close = positiveNumber(row.close);
    if (!Number.isFinite(time) || !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) continue;
    if (high < low || high < Math.max(open, close) || low > Math.min(open, close)) continue;
    let volume = finiteNumber(row.volume);
    if (!Number.isFinite(volume) || volume < 0) volume = 0;
    byTime[time] = { time, open, high, low, close, volume };
    valid += 1;
  }
  const candles = Object.keys(byTime)
    .map((key) => byTime[key])
    .sort((a, b) => a.time - b.time);
  return { candles, valid };
}

function closedCandles(candles, intervalMinutes, nowMs) {
  const spanMs = intervalMinutes * 60_000;
  return candles.filter((c) => c.time + spanMs <= nowMs);
}

export function parseYahooChart(payload, options = {}) {
  const timeframeMinutes = Number(options.timeframeMinutes || 15);
  const spec = YAHOO_TIMEFRAMES[timeframeMinutes];
  if (!spec) throw new Error(`Timeframe ${timeframeMinutes} menit tidak didukung untuk Yahoo Finance.`);
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const maxBars = Number.isInteger(options.maxBars) && options.maxBars > 0 ? options.maxBars : 3000;
  const minBars = Number.isInteger(options.minBars) && options.minBars > 0 ? options.minBars : 2;

  if (!payload || typeof payload !== 'object') throw new Error('Respons Yahoo Finance tidak valid.');
  const chart = payload.chart;
  if (!chart || typeof chart !== 'object') throw new Error('Respons Yahoo Finance tidak memuat data chart.');
  if (chart.error) {
    const code = chart.error && chart.error.code !== undefined ? safeShort(chart.error.code) : '';
    if (code && /not found/i.test(code)) throw new Error('Simbol tidak ditemukan di Yahoo Finance.');
    throw new Error('Yahoo Finance menolak permintaan' + (code ? ` (kode ${code})` : '') + '.');
  }
  const result = Array.isArray(chart.result) ? chart.result[0] : null;
  if (!result || typeof result !== 'object') throw new Error('Yahoo Finance tidak mengembalikan data untuk simbol ini.');
  const timestamps = result.timestamp;
  const quote = result.indicators && Array.isArray(result.indicators.quote) ? result.indicators.quote[0] : null;
  if (!Array.isArray(timestamps) || !quote || typeof quote !== 'object') {
    throw new Error('Format data Yahoo Finance tidak dikenali.');
  }

  const rawRows = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    rawRows.push({
      time: toMillis(timestamps[i]),
      open: quote.open ? quote.open[i] : null,
      high: quote.high ? quote.high[i] : null,
      low: quote.low ? quote.low[i] : null,
      close: quote.close ? quote.close[i] : null,
      volume: quote.volume ? quote.volume[i] : null,
    });
  }
  const normalized = normalizeRows(rawRows);
  if (!normalized.candles.length) throw new Error('Yahoo Finance tidak mengembalikan candle yang valid.');

  let closed = closedCandles(normalized.candles, spec.baseMinutes, nowMs);
  if (spec.baseMinutes !== timeframeMinutes) {
    closed = resampleCandles(closed, spec.baseMinutes, timeframeMinutes);
    closed = closedCandles(closed, timeframeMinutes, nowMs);
  }
  if (closed.length > maxBars) closed = closed.slice(closed.length - maxBars);
  if (closed.length < minBars) {
    throw new Error(`Data candle close dari Yahoo Finance belum cukup (${closed.length} bar, minimal ${minBars}).`);
  }

  const meta = result.meta && typeof result.meta === 'object' ? result.meta : {};
  const rawLast = normalized.candles[normalized.candles.length - 1];
  let quotePrice = positiveNumber(meta.regularMarketPrice);
  let quoteTime = toMillis(meta.regularMarketTime);
  let quoteSource = 'regularMarket';
  if (!Number.isFinite(quotePrice)) {
    quotePrice = rawLast.close;
    quoteTime = rawLast.time;
    quoteSource = 'lastCandle';
  }
  if (!Number.isFinite(quoteTime)) quoteTime = rawLast.time;

  return {
    provider: 'yahoo',
    timeframeMinutes,
    candles: closed,
    quote: { price: quotePrice, time: quoteTime, source: quoteSource },
    meta: {
      symbol: safeShort(meta.symbol),
      exchange: safeShort(meta.exchangeName),
      instrumentType: safeShort(meta.instrumentType),
      currency: safeShort(meta.currency),
      timezone: safeShort(meta.exchangeTimezoneName),
    },
    rawCount: normalized.valid,
    closedCount: closed.length,
  };
}

function twelveErrorMessage(payload) {
  const rawCode = payload && payload.code;
  const code = finiteNumber(rawCode);
  const n = Number.isFinite(code) ? Math.trunc(code) : 0;
  if (n === 401 || n === 403) return `API key Twelve Data ditolak atau tidak valid (kode ${n}).`;
  if (n === 429) return 'Batas permintaan Twelve Data tercapai (kode 429). Coba lagi beberapa saat lagi.';
  if (n === 404) return 'Simbol tidak ditemukan di Twelve Data (kode 404).';
  if (n > 0) return `Twelve Data menolak permintaan (kode ${n}).`;
  return 'Twelve Data mengembalikan error.';
}

function parseUtcDatetime(value) {
  const s = String(value === null || value === undefined ? '' : value).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
  }
  return NaN;
}

export function parseTwelveData(payload, options = {}) {
  const timeframeMinutes = Number(options.timeframeMinutes || 15);
  if (!TWELVE_INTERVALS[timeframeMinutes]) {
    throw new Error(`Timeframe ${timeframeMinutes} menit tidak didukung untuk Twelve Data.`);
  }
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const maxBars = Number.isInteger(options.maxBars) && options.maxBars > 0 ? options.maxBars : 3000;
  const minBars = Number.isInteger(options.minBars) && options.minBars > 0 ? options.minBars : 2;

  if (!payload || typeof payload !== 'object') throw new Error('Respons Twelve Data tidak valid.');
  if (payload.status === 'error' || (payload.code !== undefined && !Array.isArray(payload.values))) {
    throw new Error(twelveErrorMessage(payload));
  }
  if (!Array.isArray(payload.values)) throw new Error('Respons Twelve Data tidak memuat data candle.');

  const rawRows = [];
  for (let i = 0; i < payload.values.length; i += 1) {
    const v = payload.values[i];
    if (!v) continue;
    rawRows.push({
      time: parseUtcDatetime(v.datetime),
      open: v.open,
      high: v.high,
      low: v.low,
      close: v.close,
      volume: v.volume,
    });
  }
  const normalized = normalizeRows(rawRows);
  if (!normalized.candles.length) throw new Error('Twelve Data tidak mengembalikan candle yang valid.');

  let closed = closedCandles(normalized.candles, timeframeMinutes, nowMs);
  if (closed.length > maxBars) closed = closed.slice(closed.length - maxBars);
  if (closed.length < minBars) {
    throw new Error(`Data candle close dari Twelve Data belum cukup (${closed.length} bar, minimal ${minBars}).`);
  }

  const rawLast = normalized.candles[normalized.candles.length - 1];
  const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};
  const currency = meta.currency_quote ? safeShort(meta.currency_quote) : null;

  return {
    provider: 'twelvedata',
    timeframeMinutes,
    candles: closed,
    quote: { price: rawLast.close, time: rawLast.time, source: 'lastCandle' },
    meta: {
      symbol: safeShort(meta.symbol),
      exchange: null,
      instrumentType: safeShort(meta.type),
      currency,
      timezone: 'UTC',
    },
    rawCount: normalized.valid,
    closedCount: closed.length,
  };
}

export function parseMarketResponse(provider, payload, options = {}) {
  const prov = String(provider || '').trim().toLowerCase();
  let data = payload;
  if (typeof data === 'string') {
    if (data.length > 6 * 1024 * 1024) throw new Error('Respons provider terlalu besar.');
    try {
      data = JSON.parse(data);
    } catch (e) {
      throw new Error('Respons provider tidak valid (bukan JSON).');
    }
  }
  if (!data || typeof data !== 'object') throw new Error('Respons provider kosong atau tidak valid.');
  if (prov === 'yahoo') return parseYahooChart(data, options);
  if (prov === 'twelvedata') return parseTwelveData(data, options);
  throw new Error('Provider data tidak didukung.');
}
