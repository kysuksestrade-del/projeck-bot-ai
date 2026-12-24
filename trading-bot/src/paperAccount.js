/**
 * Persistensi akun paper trading di file JSON (khusus Node.js).
 * Logika replay murni ada di paperCore.js agar juga dipakai APK WebView.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { validateCandles } from './dataCore.js';
import {
  DEFAULT_PAPER_SETTINGS,
  PAPER_ACCOUNT_VERSION,
  createPaperAccount,
  replayPaperAccount,
} from './paperCore.js';

export { DEFAULT_PAPER_SETTINGS, PAPER_ACCOUNT_VERSION, createPaperAccount, replayPaperAccount };

export async function loadPaperAccount(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== PAPER_ACCOUNT_VERSION) {
      throw new Error(`File akun paper ${filePath} tidak dikenali versinya.`);
    }
    return parsed;
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) throw new Error(`File akun paper ${filePath} rusak (JSON tidak valid).`);
    throw error;
  }
}

export async function savePaperAccount(filePath, account) {
  const resolved = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  const tempPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(account, null, 2) + '\n', 'utf8');
  await fs.rename(tempPath, resolved);
  return resolved;
}

/**
 * Muat (atau buat) akun paper lalu replay candle yang belum pernah diproses.
 * Jika akun sudah ada dengan strategi berbeda, lempar error agar tidak mencampur riwayat.
 */
export async function runPaperReplay({
  filePath,
  candles,
  strategyId = 'multi_momentum',
  strategyParams = {},
  settings = {},
  minBars = 60,
  reset = false,
}) {
  validateCandles(candles);
  let account = reset ? null : await loadPaperAccount(filePath);
  if (account && (account.strategyId !== strategyId || JSON.stringify(account.strategyParams) !== JSON.stringify(strategyParams || {}))) {
    throw new Error('Akun paper sudah memakai strategi/parameter berbeda. Gunakan --reset atau file state lain.');
  }
  if (!account) {
    account = createPaperAccount({ strategyId, strategyParams, settings });
  }

  const pending = account.lastCandleTime === null ? candles : candles.filter((c) => c.time > account.lastCandleTime);
  const outcome = replayPaperAccount({ account, newCandles: pending, minBars });
  await savePaperAccount(filePath, outcome.account);
  return outcome;
}
