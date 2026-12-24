/**
 * Sumber data candle untuk backtest / paper trading:
 * - generator data sintetis deterministik (untuk demo & test, tanpa koneksi internet),
 * - parser CSV dan loader JSON,
 * - validasi candle (open time, high/low, urutan waktu).
 * Tidak ada data pasar asli yang diklaim di sini; data sintetis hanya untuk latihan.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

export function validateCandles(candles, { minBars = 2 } = {}) {
  if (!Array.isArray(candles) || candles.length < minBars) {
    throw new Error(`candles minimal ${minBars} bar.`);
  }
  let prevTime = -Infinity;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    if (!c || !Number.isFinite(c.time) || !Number.isFinite(c.open) || !Number.isFinite(c.high) || !Number.isFinite(c.low) || !Number.isFinite(c.close)) {
      throw new Error(`candle #${i} tidak memiliki time/open/high/low/close numerik.`);
    }
    if (c.low <= 0 || c.high <= 0 || c.open <= 0 || c.close <= 0) {
      throw new Error(`candle #${i} memiliki harga <= 0.`);
    }
    if (c.high < c.low || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close)) {
      throw new Error(`candle #${i} tidak konsisten (high/low vs open/close).`);
    }
    if (c.time <= prevTime) {
      throw new Error(`candles harus terurut naik dan unik berdasarkan waktu (candle #${i}).`);
    }
    prevTime = c.time;
  }
  return true;
}

export function mulberry32(seed) {
  let state = (Number(seed) >>> 0) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function roundPrice(value) {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * Data sintetis dengan rezim tren berganti (naik/turun/sideways) + mean reversion ringan.
 * Deterministik untuk seed yang sama. Bukan prediksi pasar.
 */
export function generateSyntheticCandles({
  bars = 1500,
  startTime = Date.UTC(2025, 0, 6, 0, 0, 0),
  baseTimeframeMinutes = 15,
  startPrice = 1.1,
  seed = 42,
  volatility = 0.0011,
} = {}) {
  if (!Number.isInteger(bars) || bars < 50) throw new Error('bars harus bilangan bulat >= 50.');
  if (!Number.isInteger(baseTimeframeMinutes) || baseTimeframeMinutes <= 0) throw new Error('baseTimeframeMinutes harus bilangan bulat > 0.');
  if (!Number.isFinite(startPrice) || startPrice <= 0) throw new Error('startPrice harus > 0.');
  if (!Number.isFinite(volatility) || volatility <= 0) throw new Error('volatility harus > 0.');

  const rand = mulberry32(seed);
  const baseMs = baseTimeframeMinutes * 60_000;
  const candles = [];
  let price = startPrice;
  let regimeLeft = 0;
  let regimeDrift = 0;
  let regimeVol = 1;

  for (let i = 0; i < bars; i += 1) {
    if (regimeLeft <= 0) {
      const kind = rand();
      regimeLeft = 24 + Math.floor(rand() * 110);
      if (kind < 0.36) {
        regimeDrift = volatility * (0.35 + rand() * 0.5);
        regimeVol = 0.85;
      } else if (kind < 0.72) {
        regimeDrift = -volatility * (0.35 + rand() * 0.5);
        regimeVol = 0.85;
      } else {
        regimeDrift = (rand() - 0.5) * volatility * 0.12;
        regimeVol = 0.65;
      }
    }
    regimeLeft -= 1;

    const open = price;
    const revert = -0.02 * ((price - startPrice) / startPrice) * volatility;
    const shock = gaussian(rand) * volatility * regimeVol;
    const close = Math.max(startPrice * 0.2, open * (1 + regimeDrift + revert + shock));
    const body = Math.abs(close - open);
    const wickBase = (volatility * regimeVol * 0.55 + body * 0.45) * (0.35 + rand() * 1.1);
    const high = Math.max(open, close) * (1 + wickBase * (0.4 + rand() * 0.6));
    const low = Math.min(open, close) * (1 - wickBase * (0.4 + rand() * 0.6));
    const volume = Math.round(900 + rand() * 3200 + (Math.abs(shock) / volatility) * 650);

    candles.push({
      time: startTime + i * baseMs,
      open: roundPrice(open),
      high: roundPrice(high),
      low: roundPrice(low),
      close: roundPrice(close),
      volume,
    });
    price = close;
  }

  validateCandles(candles);
  return candles;
}

function parseTime(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('Kolom waktu kosong.');
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    if (!Number.isFinite(num)) throw new Error(`Waktu tidak valid: ${raw}`);
    return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
  }
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) throw new Error(`Waktu tidak dapat diparse: ${raw}`);
  return parsed;
}

/**
 * Parser CSV sederhana (pemisah koma atau titik koma), header wajib.
 * Kolom: time/date/datetime/timestamp, open, high, low, close, volume (opsional).
 */
export function parseCsvCandles(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('CSV kosong.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('CSV memerlukan header dan minimal satu baris data.');
  const delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const header = lines[0].split(delimiter).map((col) => col.trim().toLowerCase().replace(/^"|"$/g, ''));
  const timeAliases = ['time', 'date', 'datetime', 'timestamp'];
  const timeIndex = header.findIndex((col) => timeAliases.includes(col));
  const findColumn = (name) => header.findIndex((col) => col === name);
  const openIndex = findColumn('open');
  const highIndex = findColumn('high');
  const lowIndex = findColumn('low');
  const closeIndex = findColumn('close');
  const volumeIndex = findColumn('volume');
  if (timeIndex < 0 || openIndex < 0 || highIndex < 0 || lowIndex < 0 || closeIndex < 0) {
    throw new Error('Header CSV wajib memuat time/date, open, high, low, close.');
  }

  const candles = [];
  for (let lineNo = 1; lineNo < lines.length; lineNo += 1) {
    const cols = lines[lineNo].split(delimiter).map((col) => col.trim().replace(/^"|"$/g, ''));
    const num = (index) => {
      if (index < 0) return 0;
      const value = Number(cols[index]);
      if (!Number.isFinite(value)) throw new Error(`Nilai bukan angka di baris ${lineNo + 1}: ${cols[index]}`);
      return value;
    };
    candles.push({
      time: parseTime(cols[timeIndex]),
      open: num(openIndex),
      high: num(highIndex),
      low: num(lowIndex),
      close: num(closeIndex),
      volume: volumeIndex >= 0 && cols[volumeIndex] !== '' ? num(volumeIndex) : 0,
    });
  }
  validateCandles(candles);
  return candles;
}

export function toCsvCandles(candles) {
  const rows = ['time,open,high,low,close,volume'];
  for (const c of candles) {
    rows.push([new Date(c.time).toISOString(), c.open, c.high, c.low, c.close, c.volume ?? 0].join(','));
  }
  return rows.join('\n') + '\n';
}

export async function loadCandlesFromFile(filePath) {
  const resolved = path.resolve(filePath);
  const raw = await fs.readFile(resolved, 'utf8');
  let candles;
  if (resolved.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(raw);
    candles = Array.isArray(parsed) ? parsed : parsed.candles;
  } else {
    candles = parseCsvCandles(raw);
  }
  validateCandles(candles);
  return candles;
}
