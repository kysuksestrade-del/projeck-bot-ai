/**
 * Loader data candle untuk Node.js (CLI/test).
 * Fungsi murni (validasi, generator sintetis, parser CSV) ada di dataCore.js
 * agar juga dapat dipakai di bundle WebView Android.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseCsvCandles, validateCandles } from './dataCore.js';

export * from './dataCore.js';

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
