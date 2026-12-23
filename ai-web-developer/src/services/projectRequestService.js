import { query } from '../config/database.js';
import { badRequest, notFound } from '../utils/errors.js';
import {
  optionalString,
  parsePagination,
  pickDefined,
  requireString,
} from '../utils/helpers.js';
import { getClientById } from './clientService.js';

export const REQUEST_CATEGORIES = ['new_project', 'feature', 'bug', 'maintenance', 'question', 'other'];
export const REQUEST_STATUSES = ['new', 'reviewed', 'approved', 'in_progress', 'completed', 'rejected'];
export const REQUEST_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const REQUEST_SOURCES = ['whatsapp', 'dashboard', 'website'];

const REQUEST_SELECT = `
  SELECT r.*, c.name AS client_name, c.business_name, c.wa_phone,
    p.name AS project_name, p.slug AS project_slug, cv.subject AS conversation_subject
  FROM project_requests r
  JOIN clients c ON c.id = r.client_id
  LEFT JOIN projects p ON p.id = r.project_id
  LEFT JOIN conversations cv ON cv.id = r.conversation_id
`;

async function assertProjectBelongsToClient(projectId, clientId) {
  const rows = await query('SELECT id, client_id, name FROM projects WHERE id = ?', [projectId]);
  if (!rows.length) throw badRequest('Proyek terkait tidak ditemukan.');
  if (Number(rows[0].client_id) !== Number(clientId)) {
    throw badRequest('Proyek terkait bukan milik client tersebut.');
  }
  return rows[0];
}

export async function createRequest(input = {}) {
  const clientId = Number(input.client_id);
  if (!Number.isSafeInteger(clientId) || clientId <= 0) throw badRequest('client_id wajib diisi.');
  await getClientById(clientId);

  const title = requireString(input.title, 'Judul permintaan', { min: 3, max: 200 });
  const requestText = requireString(input.request_text, 'Isi permintaan', { min: 3, max: 10000 });
  const category = input.category || 'other';
  if (!REQUEST_CATEGORIES.includes(category)) throw badRequest('Kategori permintaan tidak valid.');
  const priority = input.priority || 'medium';
  if (!REQUEST_PRIORITIES.includes(priority)) throw badRequest('Prioritas permintaan tidak valid.');
  const source = input.source || 'whatsapp';
  if (!REQUEST_SOURCES.includes(source)) throw badRequest('Sumber permintaan tidak valid.');

  let projectId = null;
  if (input.project_id !== undefined && input.project_id !== null && input.project_id !== '') {
    projectId = Number(input.project_id);
    if (!Number.isSafeInteger(projectId) || projectId <= 0) throw badRequest('project_id tidak valid.');
    await assertProjectBelongsToClient(projectId, clientId);
  }

  let conversationId = null;
  if (input.conversation_id !== undefined && input.conversation_id !== null && input.conversation_id !== '') {
    conversationId = Number(input.conversation_id);
    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) throw badRequest('conversation_id tidak valid.');
    const conv = await query('SELECT id, client_id FROM conversations WHERE id = ?', [conversationId]);
    if (!conv.length) throw badRequest('Percakapan terkait tidak ditemukan.');
    if (Number(conv[0].client_id) !== clientId) throw badRequest('Percakapan terkait bukan milik client tersebut.');
  }

  const result = await query(
    `INSERT INTO project_requests
      (client_id, project_id, conversation_id, title, request_text, category, status, priority, source)
     VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
    [clientId, projectId, conversationId, title, requestText, category, priority, source],
  );
  return getRequestById(result.insertId);
}

export async function getRequestById(id) {
  const rows = await query(`${REQUEST_SELECT} WHERE r.id = ?`, [id]);
  if (!rows.length) throw notFound('Permintaan proyek');
  return rows[0];
}

export async function listRequests(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.client_id) {
    where.push('r.client_id = ?');
    params.push(Number(filters.client_id));
  }
  if (filters.project_id) {
    where.push('r.project_id = ?');
    params.push(Number(filters.project_id));
  }
  if (filters.status) {
    if (!REQUEST_STATUSES.includes(filters.status)) throw badRequest('Status permintaan tidak valid.');
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.category) {
    if (!REQUEST_CATEGORIES.includes(filters.category)) throw badRequest('Kategori permintaan tidak valid.');
    where.push('r.category = ?');
    params.push(filters.category);
  }
  if (filters.search) {
    where.push('(r.title LIKE ? OR r.request_text LIKE ? OR c.name LIKE ? OR c.wa_phone LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await query(`SELECT COUNT(*) AS total FROM project_requests r JOIN clients c ON c.id = r.client_id ${whereSql}`, params))[0]
      .total,
  );
  const items = await query(`${REQUEST_SELECT} ${whereSql} ORDER BY r.id DESC LIMIT ${limit} OFFSET ${offset}`, params);
  return { items, meta: meta(total) };
}

export async function updateRequest(id, input = {}) {
  const current = await getRequestById(id);
  const picked = pickDefined(input, ['title', 'request_text', 'category', 'status', 'priority', 'project_id']);
  const updates = {};

  if (picked.title !== undefined) updates.title = requireString(picked.title, 'Judul permintaan', { min: 3, max: 200 });
  if (picked.request_text !== undefined) {
    updates.request_text = requireString(picked.request_text, 'Isi permintaan', { min: 3, max: 10000 });
  }
  if (picked.category !== undefined) {
    if (!REQUEST_CATEGORIES.includes(picked.category)) throw badRequest('Kategori permintaan tidak valid.');
    updates.category = picked.category;
  }
  if (picked.status !== undefined) {
    if (!REQUEST_STATUSES.includes(picked.status)) throw badRequest('Status permintaan tidak valid.');
    updates.status = picked.status;
  }
  if (picked.priority !== undefined) {
    if (!REQUEST_PRIORITIES.includes(picked.priority)) throw badRequest('Prioritas permintaan tidak valid.');
    updates.priority = picked.priority;
  }
  if (picked.project_id !== undefined) {
    if (picked.project_id === null || picked.project_id === '') {
      updates.project_id = null;
    } else {
      const projectId = Number(picked.project_id);
      if (!Number.isSafeInteger(projectId) || projectId <= 0) throw badRequest('project_id tidak valid.');
      await assertProjectBelongsToClient(projectId, current.client_id);
      updates.project_id = projectId;
    }
  }

  const keys = Object.keys(updates);
  if (!keys.length) return current;
  await query(`UPDATE project_requests SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((key) => updates[key]),
    id,
  ]);
  return getRequestById(id);
}

export async function deleteRequest(id) {
  await getRequestById(id);
  await query('DELETE FROM project_requests WHERE id = ?', [id]);
}
