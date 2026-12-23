import fs from 'node:fs/promises';
import path from 'node:path';

/** Deretan angka unik berbasis waktu untuk nomor WA / nama uji. */
export function uniqueDigits(prefix = '08', length = 8) {
  const stamp = String(Date.now()).slice(-length);
  return `${prefix}${stamp}`;
}

export function uniqueSuffix() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollUntil(check, { timeoutMs = 45000, intervalMs = 250, label = 'kondisi' } = {}) {
  const startedAt = Date.now();
  let lastError = null;
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  const suffix = lastError ? ` (error terakhir: ${lastError.message})` : '';
  throw new Error(`Timeout menunggu ${label} setelah ${timeoutMs} ms${suffix}.`);
}

/**
 * Pembersih data uji: menghapus baris DB (hard delete) dan folder/berkas yang dibuat selama pengujian
 * agar database dan folder projects/ kembali bersih setelah `npm test`.
 */
export function createCleanupTracker() {
  const clientIds = new Set();
  const projectIds = new Set();
  const files = new Set();

  return {
    trackClient(id) {
      if (id) clientIds.add(Number(id));
    },
    trackProject(id) {
      if (id) projectIds.add(Number(id));
    },
    trackFile(filePath) {
      if (filePath) files.add(filePath);
    },
    async cleanup({ query, projectsDir }) {
      const cIds = [...clientIds].filter((id) => Number.isSafeInteger(id) && id > 0);
      const pIdSet = new Set([...projectIds].filter((id) => Number.isSafeInteger(id) && id > 0));

      for (const file of files) {
        await fs.rm(file, { recursive: true, force: true }).catch(() => {});
      }

      // Sertakan juga proyek yang dibuat otomatis milik client uji (mis. auto-build dari chat)
      // agar tidak ada proyek tertinggal yang menghalangi penghapusan client (FK RESTRICT).
      if (cIds.length) {
        const cMarks = cIds.map(() => '?').join(', ');
        const owned = await query(`SELECT id FROM projects WHERE client_id IN (${cMarks})`, cIds).catch(() => []);
        for (const row of owned) pIdSet.add(Number(row.id));
      }

      const pIds = [...pIdSet];
      if (pIds.length) {
        const marks = pIds.map(() => '?').join(', ');
        const rows = await query(`SELECT slug FROM projects WHERE id IN (${marks})`, pIds).catch(() => []);
        await query(`DELETE FROM ai_activity_logs WHERE project_id IN (${marks})`, pIds).catch(() => {});
        await query(`DELETE FROM projects WHERE id IN (${marks})`, pIds).catch(() => {});
        for (const row of rows) {
          if (row.slug && /^[a-z0-9-]+$/.test(row.slug)) {
            await fs.rm(path.join(projectsDir, row.slug), { recursive: true, force: true }).catch(() => {});
          }
        }
      }

      if (cIds.length) {
        const marks = cIds.map(() => '?').join(', ');
        const conversations = await query(`SELECT id FROM conversations WHERE client_id IN (${marks})`, cIds).catch(() => []);
        const conversationIds = conversations.map((row) => row.id);
        await query(`DELETE FROM ai_activity_logs WHERE client_id IN (${marks})`, cIds).catch(() => {});
        if (conversationIds.length) {
          const cMarks = conversationIds.map(() => '?').join(', ');
          await query(`DELETE FROM ai_activity_logs WHERE conversation_id IN (${cMarks})`, conversationIds).catch(() => {});
        }
        await query(`DELETE FROM clients WHERE id IN (${marks})`, cIds).catch(() => {});
      }
    },
  };
}
