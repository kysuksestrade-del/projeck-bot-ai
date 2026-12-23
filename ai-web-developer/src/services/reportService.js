import { query } from '../config/database.js';
import { badRequest, notFound } from '../utils/errors.js';
import {
  optionalString,
  parseJson,
  parsePagination,
  pickDefined,
  requireString,
  toJsonParam,
} from '../utils/helpers.js';

export const REPORT_TYPES = ['project', 'bug_fix', 'maintenance', 'deployment'];
const REPORT_STATUSES = ['draft', 'final'];

function normalizeReport(row) {
  return row ? { ...row, metadata: parseJson(row.metadata, null) } : row;
}

export async function createReport(input = {}) {
  const projectId = Number(input.project_id);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) throw badRequest('project_id tidak valid.');
  const reportType = input.report_type || 'project';
  if (!REPORT_TYPES.includes(reportType)) throw badRequest('Tipe laporan tidak valid.');
  const status = input.status || 'final';
  if (!REPORT_STATUSES.includes(status)) throw badRequest('Status laporan tidak valid.');
  const title = requireString(input.title, 'Judul laporan', { min: 3, max: 200 });
  const summary = optionalString(input.summary, 'Ringkasan', { max: 5000 });
  const content = optionalString(input.content, 'Isi laporan', { max: 200000 });

  const result = await query(
    `INSERT INTO project_reports (project_id, report_type, title, summary, content, status, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [projectId, reportType, title, summary, content, status, toJsonParam(input.metadata ?? null)],
  );
  return getReportById(result.insertId);
}

export async function getReportById(id) {
  const rows = await query(
    `SELECT r.*, p.name AS project_name, p.slug AS project_slug
     FROM project_reports r JOIN projects p ON p.id = r.project_id WHERE r.id = ?`,
    [id],
  );
  if (!rows.length) throw notFound('Laporan proyek');
  return normalizeReport(rows[0]);
}

export async function listReports(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.project_id) {
    where.push('r.project_id = ?');
    params.push(Number(filters.project_id));
  }
  if (filters.report_type) {
    if (!REPORT_TYPES.includes(filters.report_type)) throw badRequest('Tipe laporan tidak valid.');
    where.push('r.report_type = ?');
    params.push(filters.report_type);
  }
  if (filters.status) {
    if (!REPORT_STATUSES.includes(filters.status)) throw badRequest('Status laporan tidak valid.');
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    where.push('(r.title LIKE ? OR r.summary LIKE ? OR p.name LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await query(`SELECT COUNT(*) AS total FROM project_reports r JOIN projects p ON p.id = r.project_id ${whereSql}`, params))[0]
      .total,
  );
  const rows = await query(
    `SELECT r.id, r.project_id, r.report_type, r.title, r.summary, r.status, r.metadata, r.created_at, r.updated_at,
            p.name AS project_name, p.slug AS project_slug
     FROM project_reports r JOIN projects p ON p.id = r.project_id
     ${whereSql}
     ORDER BY r.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items: rows.map(normalizeReport), meta: meta(total) };
}

export async function updateReport(id, input = {}) {
  await getReportById(id);
  const picked = pickDefined(input, ['title', 'summary', 'content', 'status', 'report_type']);
  const updates = {};
  if (picked.title !== undefined) updates.title = requireString(picked.title, 'Judul laporan', { min: 3, max: 200 });
  if (picked.summary !== undefined) updates.summary = optionalString(picked.summary, 'Ringkasan', { max: 5000 });
  if (picked.content !== undefined) updates.content = optionalString(picked.content, 'Isi laporan', { max: 200000 });
  if (picked.status !== undefined) {
    if (!REPORT_STATUSES.includes(picked.status)) throw badRequest('Status laporan tidak valid.');
    updates.status = picked.status;
  }
  if (picked.report_type !== undefined) {
    if (!REPORT_TYPES.includes(picked.report_type)) throw badRequest('Tipe laporan tidak valid.');
    updates.report_type = picked.report_type;
  }
  const keys = Object.keys(updates);
  if (!keys.length) return getReportById(id);
  await query(`UPDATE project_reports SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((key) => updates[key]),
    id,
  ]);
  return getReportById(id);
}

export async function deleteReport(id) {
  await getReportById(id);
  await query('DELETE FROM project_reports WHERE id = ?', [id]);
}
