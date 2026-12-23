import { query } from '../config/database.js';
import { notFound } from '../utils/errors.js';
import { parsePagination } from '../utils/helpers.js';

export function detectLanguage(filePath = '') {
  const ext = String(filePath).toLowerCase().split('.').pop();
  const map = {
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    json: 'json',
    html: 'html',
    htm: 'html',
    css: 'css',
    sql: 'sql',
    md: 'markdown',
    txt: 'text',
    ts: 'typescript',
    jsx: 'javascript',
    tsx: 'typescript',
    php: 'php',
    py: 'python',
    yml: 'yaml',
    yaml: 'yaml',
    sh: 'shell',
    dockerfile: 'dockerfile',
  };
  return map[ext] ?? 'text';
}

export async function recordProjectFile({ projectId, filePath, action = 'created', sizeBytes = 0, checksum = null }) {
  await query(
    `INSERT INTO project_files (project_id, file_path, file_type, language, size_bytes, checksum, last_action)
     VALUES (?, ?, 'file', ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       language = VALUES(language),
       size_bytes = VALUES(size_bytes),
       checksum = VALUES(checksum),
       last_action = VALUES(last_action)`,
    [projectId, filePath, detectLanguage(filePath), Math.max(0, Math.round(sizeBytes)), checksum, action],
  );
}

export async function listProjectFiles(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];
  if (filters.project_id) {
    where.push('pf.project_id = ?');
    params.push(Number(filters.project_id));
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await query(`SELECT COUNT(*) AS total FROM project_files pf JOIN projects p ON p.id = pf.project_id ${whereSql}`, params))[0]
      .total,
  );
  const items = await query(
    `SELECT pf.*, p.name AS project_name, p.slug AS project_slug
     FROM project_files pf JOIN projects p ON p.id = pf.project_id
     ${whereSql}
     ORDER BY pf.project_id DESC, pf.file_path ASC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items, meta: meta(total) };
}

export async function getProjectFileById(id) {
  const rows = await query(
    `SELECT pf.*, p.name AS project_name, p.slug AS project_slug
     FROM project_files pf JOIN projects p ON p.id = pf.project_id WHERE pf.id = ?`,
    [id],
  );
  if (!rows.length) throw notFound('File proyek');
  return rows[0];
}
