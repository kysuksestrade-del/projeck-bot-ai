/**
 * Simulator bridge MT5 lokal untuk pengujian integrasi (BUKAN koneksi broker).
 * Server HTTP hanya listen di 127.0.0.1, mewajibkan Bearer token, dan TIDAK PERNAH
 * meneruskan order ke broker mana pun.
 */

import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { generateSyntheticCandles } from './dataCore.js';

function hashSeed(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function timeframeMinutes(timeframe) {
  const map = { M1: 1, M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440 };
  return map[String(timeframe || '').toUpperCase()] || null;
}

function tokenMatches(expected, headerValue) {
  const prefix = 'Bearer ';
  if (typeof headerValue !== 'string' || !headerValue.startsWith(prefix)) return false;
  const provided = Buffer.from(headerValue.slice(prefix.length), 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (provided.length !== expectedBuffer.length) return false;
  return timingSafeEqual(provided, expectedBuffer);
}

function readJsonBody(req, limitBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limitBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new Error('Body terlalu besar.'));
        return;
      }
      if (!chunks.length) {
        reject(new Error('Body JSON kosong.'));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Body bukan JSON yang valid.'));
      }
    });
    req.on('error', () => reject(new Error('Gagal membaca body.')));
  });
}

export function createBridgeSimServer({ token, initialBalance = 10_000 } = {}) {
  const safeToken = String(token || '').trim();
  if (!safeToken) throw new Error('Token simulator bridge wajib diisi.');

  const orders = [];
  let orderSequence = 0;

  function send(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        send(res, 200, { status: 'ok', service: 'mt5-bridge-sim', dryRun: true });
        return;
      }
      if (!tokenMatches(safeToken, req.headers.authorization)) {
        send(res, 401, { error: 'Token bridge tidak valid.' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/candles') {
        const symbol = String(url.searchParams.get('symbol') || 'EURUSD');
        const timeframe = String(url.searchParams.get('timeframe') || 'M15').toUpperCase();
        const count = Number(url.searchParams.get('count') || 500);
        const minutes = timeframeMinutes(timeframe);
        if (!/^[A-Za-z0-9._#-]{1,24}$/.test(symbol) || !minutes || !Number.isInteger(count) || count < 10 || count > 5000) {
          send(res, 400, { error: 'Parameter symbol/timeframe/count tidak valid.' });
          return;
        }
        const candles = generateSyntheticCandles({
          bars: count,
          baseTimeframeMinutes: minutes,
          seed: hashSeed(`${symbol}:${timeframe}`),
          startPrice: symbol.toUpperCase().startsWith('XAU') ? 2300 : 1.1,
          volatility: minutes >= 60 ? 0.002 : 0.0011,
        }).map((candle) => ({ ...candle }));
        send(res, 200, { symbol, timeframe, count: candles.length, simulated: true, candles });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/account') {
        send(res, 200, { login: 0, currency: 'USD', balance: initialBalance, equity: initialBalance, simulated: true });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/orders') {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          send(res, 400, { error: error.message });
          return;
        }
        const side = String(body.side || '').toLowerCase();
        const symbol = String(body.symbol || '');
        const volume = Number(body.volume);
        if (!['buy', 'sell'].includes(side) || !/^[A-Za-z0-9._#-]{1,24}$/.test(symbol) || !Number.isFinite(volume) || volume <= 0 || volume > 100) {
          send(res, 422, { error: 'Order tidak valid (side/symbol/volume).' });
          return;
        }
        orderSequence += 1;
        const order = {
          orderId: `sim-${Date.now()}-${orderSequence}`,
          symbol,
          side,
          volume,
          sl: body.sl ?? null,
          tp: body.tp ?? null,
          comment: typeof body.comment === 'string' ? body.comment.slice(0, 120) : '',
          magic: Number.isInteger(body.magic) ? body.magic : 0,
          createdAt: new Date().toISOString(),
        };
        orders.push(order);
        send(res, 201, {
          ok: true,
          dryRun: true,
          orderId: order.orderId,
          order,
          note: 'Simulator lokal: order tidak diteruskan ke broker.',
        });
        return;
      }

      send(res, 404, { error: 'Endpoint tidak ditemukan.' });
    } catch {
      send(res, 500, { error: 'Kesalahan internal simulator bridge.' });
    }
  });

  server.getOrders = () => orders.map((order) => ({ ...order }));
  return server;
}
