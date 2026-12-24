/**
 * Klien bridge MT5 lokal (opsional).
 * Aturan keamanan:
 * - Bridge hanya boleh di host lokal (127.0.0.1 / localhost / ::1); tidak ada kredensial di URL.
 * - Token hanya dikirim lewat header Authorization dan tidak pernah dimasukkan ke pesan error/log.
 * - Order live DIBLOKIR kecuali LIVE_TRADING_ENABLED=true dan token tersedia.
 * Bridge ini tidak mengirim order sendiri; IA hanya meneruskan ke bridge yang Anda jalankan.
 */

import { validateCandles } from './dataCore.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export function validateBridgeUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl));
  } catch {
    throw new Error('MT5_BRIDGE_URL tidak valid.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Protokol MT5_BRIDGE_URL harus http atau https.');
  }
  if (url.username || url.password) {
    throw new Error('MT5_BRIDGE_URL tidak boleh memuat username/password.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error('Bridge MT5 hanya diizinkan di host lokal (127.0.0.1, localhost, atau ::1).');
  }
  return url;
}

function assertSymbol(symbol) {
  const value = String(symbol ?? '').trim();
  if (!/^[A-Za-z0-9._#-]{1,24}$/.test(value)) throw new Error('Symbol tidak valid.');
  return value;
}

function assertTimeframe(timeframe) {
  const value = String(timeframe ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}$/.test(value)) throw new Error('Timeframe tidak valid.');
  return value;
}

export function normalizeBridgeCandles(rawCandles) {
  if (!Array.isArray(rawCandles)) throw new Error('Respons candle bridge tidak berbentuk array.');
  const candles = rawCandles.map((c) => ({
    time: Number(c.time),
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: Number(c.volume ?? 0),
  }));
  validateCandles(candles);
  return candles;
}

export class Mt5BridgeClient {
  #token;
  #fetch;
  #timeoutMs;

  constructor({ baseUrl, token = '', liveTradingEnabled = false, fetchImpl = globalThis.fetch, timeoutMs = 10_000 }) {
    this.url = validateBridgeUrl(baseUrl);
    this.#token = String(token || '').trim();
    this.liveTradingEnabled = Boolean(liveTradingEnabled);
    this.#fetch = fetchImpl;
    this.#timeoutMs = timeoutMs;
  }

  /** Info aman untuk ditampilkan (tanpa token). */
  describe() {
    return {
      baseUrl: this.url.origin,
      tokenConfigured: Boolean(this.#token),
      liveTradingEnabled: this.liveTradingEnabled,
    };
  }

  async #request(method, pathName, { body = null, auth = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== null) headers['Content-Type'] = 'application/json';
    if (auth) {
      if (!this.#token) throw new Error('MT5_BRIDGE_TOKEN belum diisi; bridge menolak permintaan tanpa token.');
      headers.Authorization = `Bearer ${this.#token}`;
    }
    let response;
    try {
      response = await this.#fetch(new URL(pathName, this.url), {
        method,
        headers,
        body: body === null ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (error) {
      const reason = error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? 'timeout' : 'koneksi gagal';
      throw new Error(`Tidak dapat menghubungi bridge MT5 di ${this.url.origin} (${reason}).`);
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message = data && typeof data.error === 'string' ? data.error : 'tanpa keterangan';
      throw new Error(`Bridge MT5 ${method} ${pathName} gagal (HTTP ${response.status}): ${message}`);
    }
    if (data === null || typeof data !== 'object') {
      throw new Error(`Respons bridge MT5 ${method} ${pathName} bukan JSON yang valid.`);
    }
    return data;
  }

  async health() {
    return this.#request('GET', '/health', { auth: false });
  }

  async getCandles({ symbol = 'EURUSD', timeframe = 'M15', count = 500 } = {}) {
    const safeSymbol = assertSymbol(symbol);
    const safeTimeframe = assertTimeframe(timeframe);
    const safeCount = Number(count);
    if (!Number.isInteger(safeCount) || safeCount < 10 || safeCount > 5000) {
      throw new Error('count candle harus bilangan bulat 10..5000.');
    }
    const query = new URLSearchParams({ symbol: safeSymbol, timeframe: safeTimeframe, count: String(safeCount) });
    const data = await this.#request('GET', `/candles?${query.toString()}`);
    return normalizeBridgeCandles(data.candles);
  }

  async getAccount() {
    return this.#request('GET', '/account');
  }

  async placeOrder(order = {}) {
    if (!this.liveTradingEnabled) {
      throw new Error('Order live diblokir: LIVE_TRADING_ENABLED bukan true. Gunakan paper trading/backtest.');
    }
    if (!this.#token) {
      throw new Error('MT5_BRIDGE_TOKEN belum diisi; order live tidak dapat dikirim.');
    }
    const side = String(order.side || '').trim().toLowerCase();
    if (!['buy', 'sell'].includes(side)) throw new Error('side order harus buy atau sell.');
    const symbol = assertSymbol(order.symbol);
    const volume = Number(order.volume);
    if (!Number.isFinite(volume) || volume <= 0 || volume > 100) {
      throw new Error('volume order harus angka > 0 dan <= 100 lot.');
    }
    const payload = { symbol, side, volume };
    for (const field of ['sl', 'tp']) {
      if (order[field] !== undefined && order[field] !== null) {
        const value = Number(order[field]);
        if (!Number.isFinite(value) || value <= 0) throw new Error(`${field} harus angka > 0.`);
        payload[field] = value;
      }
    }
    if (order.comment !== undefined) {
      const comment = String(order.comment).replace(/[\r\n\t]+/g, ' ').slice(0, 120);
      payload.comment = comment;
    }
    if (order.magic !== undefined) {
      const magic = Number(order.magic);
      if (!Number.isInteger(magic) || magic < 0) throw new Error('magic harus bilangan bulat >= 0.');
      payload.magic = magic;
    }
    return this.#request('POST', '/orders', { body: payload });
  }
}
