import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import config from '../config/env.js';
import { query } from '../config/database.js';
import { formatDateTimeForFile, slugify } from '../utils/helpers.js';

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function findMysqlDump() {
  const explicit = config.backup.mysqlDumpPath;
  if (explicit && (await fileExists(explicit))) return explicit;

  const candidates = [];
  const globParents = [
    ['C:\\laragon\\bin\\mysql', 'bin\\mysqldump.exe'],
    ['C:\\xampp\\mysql', 'bin\\mysqldump.exe'],
    ['C:\\Program Files\\MySQL', 'bin\\mysqldump.exe'],
  ];
  for (const [parent, suffix] of globParents) {
    try {
      const entries = await fs.readdir(parent, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) candidates.push(path.join(parent, entry.name, suffix));
      }
    } catch {
      // Folder tidak ada; abaikan.
    }
  }
  candidates.push('C:\\xampp\\mysql\\bin\\mysqldump.exe', '/usr/bin/mysqldump', '/usr/local/bin/mysqldump');

  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate;
  }
  return null;
}

function runMysqldump(dumpPath, targetFile) {
  const args = [
    `--host=${config.db.host}`,
    `--port=${config.db.port}`,
    `--user=${config.db.user}`,
    '--single-transaction',
    '--routines',
    '--triggers',
    '--no-tablespaces',
    '--default-character-set=utf8mb4',
    `--result-file=${targetFile}`,
    config.db.name,
  ];
  const env = { ...process.env };
  if (config.db.password) env.MYSQL_PWD = config.db.password;

  return new Promise((resolve, reject) => {
    execFile(dumpPath, args, { env, timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`mysqldump gagal: ${String(stderr || error.message).trim().slice(0, 500)}`));
      } else {
        resolve();
      }
    });
  });
}

function sqlEscape(value) {
  if (value === null || value === undefined) return 'NULL';
  if (value instanceof Date) return `'${value.toISOString().slice(0, 19).replace('T', ' ')}'`;
  if (Buffer.isBuffer(value)) return `X'${value.toString('hex')}'`;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'object') {
    return `'${JSON.stringify(value).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
  }
  return `'${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z')}'`;
}

async function dumpDatabaseWithJavaScript(targetFile) {
  const tableRows = await query('SHOW TABLES');
  const tables = tableRows.map((row) => Object.values(row)[0]).filter(Boolean);
  const chunks = [
    '-- AI Web Developer Agent - JavaScript SQL dump',
    `-- Database: ${config.db.name}`,
    `-- Dibuat: ${new Date().toISOString()}`,
    'SET FOREIGN_KEY_CHECKS=0;',
    'SET NAMES utf8mb4;',
    '',
  ];

  for (const table of tables) {
    const safeTable = `\`${String(table).replace(/`/g, '``')}\``;
    const createRows = await query(`SHOW CREATE TABLE ${safeTable}`);
    const createSql = createRows[0]?.['Create Table'];
    if (createSql) {
      chunks.push(`${createSql};`, '');
    }

    const rows = await query(`SELECT * FROM ${safeTable}`);
    if (rows.length) {
      const columns = Object.keys(rows[0]);
      const columnList = columns.map((column) => `\`${column.replace(/`/g, '``')}\``).join(', ');
      const batchSize = 50;
      for (let index = 0; index < rows.length; index += batchSize) {
        const batch = rows.slice(index, index + batchSize);
        const valuesSql = batch
          .map((row) => `(${columns.map((column) => sqlEscape(row[column])).join(', ')})`)
          .join(',\n  ');
        chunks.push(`INSERT INTO ${safeTable} (${columnList}) VALUES\n  ${valuesSql};`, '');
      }
    }
  }

  chunks.push('SET FOREIGN_KEY_CHECKS=1;', '');
  await fs.writeFile(targetFile, chunks.join('\n'), 'utf8');
  return { tableCount: tables.length };
}

async function pruneOldBackups() {
  try {
    const entries = await fs.readdir(config.backup.dir, { withFileTypes: true });
    const prefix = `${config.db.name}_`;
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.endsWith('.sql')) continue;
      const stat = await fs.stat(path.join(config.backup.dir, entry.name)).catch(() => null);
      if (stat) files.push({ name: entry.name, mtimeMs: stat.mtimeMs });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const stale = files.slice(config.backup.retention);
    for (const file of stale) {
      await fs.rm(path.join(config.backup.dir, file.name), { force: true }).catch(() => {});
    }
    return stale.length;
  } catch (error) {
    console.warn(`[backup] Gagal membersihkan backup lama: ${error.message}`);
    return 0;
  }
}

/**
 * Membuat file backup SQL di folder backups/.
 * Prioritas: mysqldump jika tersedia; fallback ke dump SQL berbasis JavaScript.
 * Hanya BACKUP_RETENTION file backup terbaru yang disimpan; sisanya dihapus otomatis.
 */
export async function createBackup({ label = null } = {}) {
  const startedAt = Date.now();
  await fs.mkdir(config.backup.dir, { recursive: true });
  const suffix = label ? `_${slugify(label, 'backup')}` : '';
  const fileName = `${config.db.name}_${formatDateTimeForFile()}_${Math.random().toString(36).slice(2, 7)}${suffix}.sql`;
  const targetFile = path.join(config.backup.dir, fileName);

  let method = 'javascript';
  let warning = null;
  const dumpPath = await findMysqlDump();

  if (dumpPath) {
    try {
      await runMysqldump(dumpPath, targetFile);
      const stat = await fs.stat(targetFile);
      if (stat.size <= 0) throw new Error('File hasil mysqldump kosong.');
      method = 'mysqldump';
    } catch (error) {
      warning = error.message;
      await fs.rm(targetFile, { force: true }).catch(() => {});
    }
  }

  if (method === 'javascript') {
    await dumpDatabaseWithJavaScript(targetFile);
  }

  const stat = await fs.stat(targetFile);
  const pruned = await pruneOldBackups();
  return {
    file_name: fileName,
    file_path: targetFile,
    relative_path: path.relative(config.rootDir, targetFile).replace(/\\/g, '/'),
    size_bytes: stat.size,
    method,
    warning,
    retention: config.backup.retention,
    pruned_old_backups: pruned,
    duration_ms: Date.now() - startedAt,
  };
}
