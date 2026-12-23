import fs from 'node:fs/promises';
import path from 'node:path';
import config from '../config/env.js';
import { query } from '../config/database.js';
import { badRequest, notFound } from '../utils/errors.js';
import {
  conciseSlug,
  optionalString,
  parseJson,
  parsePagination,
  pickDefined,
  requireString,
  toJsonParam,
} from '../utils/helpers.js';
import { getClientById } from './clientService.js';
import { getRequestById } from './projectRequestService.js';
import { ensureProjectStarterFiles } from './projectWorkspaceService.js';
import { getProjectAbsolutePath } from '../utils/projectPaths.js';

export { getProjectAbsolutePath };

export const PROJECT_STATUSES = [
  'draft',
  'planning',
  'in_progress',
  'testing',
  'review',
  'completed',
  'maintenance',
  'on_hold',
  'cancelled',
];
export const PROJECT_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const DEPLOYMENT_STATUSES = ['not_ready', 'ready', 'awaiting_approval', 'approved', 'deployed'];

const PROJECT_SELECT = `
  SELECT p.*, c.name AS client_name, c.business_name, c.wa_phone, c.email AS client_email
  FROM projects p JOIN clients c ON c.id = p.client_id
`;

function normalizeProject(row) {
  if (!row) return row;
  return { ...row, tech_stack: parseJson(row.tech_stack, []) };
}

function validateOptionalUrl(value, fieldName) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  let parsed;
  try {
    parsed = new URL(String(value));
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protokol');
  } catch {
    throw badRequest(`${fieldName} harus berupa URL http/https yang valid.`);
  }
  return parsed.toString();
}

function validateDateOnly(value, fieldName) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw badRequest(`${fieldName} harus berformat YYYY-MM-DD.`);
  return value;
}

async function generateUniqueSlug(name) {
  const base = conciseSlug(name, { fallback: 'project', maxWords: 5, maxLength: 40 });
  let candidate = base;
  let counter = 2;
  // Cek berulang sampai menemukan slug yang belum dipakai.
  for (;;) {
    const rows = await query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [candidate]);
    if (!rows.length) return candidate;
    candidate = `${base}-${counter}`.slice(0, 180);
    counter += 1;
  }
}

export async function createProject(input = {}) {
  const clientId = Number(input.client_id);
  if (!Number.isSafeInteger(clientId) || clientId <= 0) throw badRequest('client_id wajib diisi.');
  await getClientById(clientId);

  let request = null;
  if (input.request_id !== undefined && input.request_id !== null && input.request_id !== '') {
    const requestId = Number(input.request_id);
    if (!Number.isSafeInteger(requestId) || requestId <= 0) throw badRequest('request_id tidak valid.');
    request = await getRequestById(requestId);
    if (Number(request.client_id) !== clientId) throw badRequest('Permintaan terkait bukan milik client tersebut.');
  }

  const rawName = input.name ?? request?.title;
  const name = requireString(rawName, 'Nama proyek', { min: 3, max: 180 });
  const description = optionalString(input.description ?? request?.request_text, 'Deskripsi', { max: 10000 });
  const requirements = optionalString(input.requirements ?? request?.request_text, 'Kebutuhan', { max: 10000 });
  const priority = input.priority || request?.priority || 'medium';
  if (!PROJECT_PRIORITIES.includes(priority)) throw badRequest('Prioritas proyek tidak valid.');
  const status = input.status || 'planning';
  if (!PROJECT_STATUSES.includes(status) || ['cancelled'].includes(status)) {
    throw badRequest('Status awal proyek tidak valid.');
  }

  const slug = await generateUniqueSlug(name);
  const projectPath = `projects/${slug}`;
  const absolutePath = path.join(config.projectsDir, slug);
  await fs.mkdir(path.join(absolutePath, 'public'), { recursive: true });

  const techStack = Array.isArray(input.tech_stack) ? input.tech_stack.map(String).slice(0, 30) : [];
  const price = input.price === undefined || input.price === null || input.price === '' ? null : Number(input.price);
  if (price !== null && (!Number.isFinite(price) || price < 0)) throw badRequest('Harga proyek tidak valid.');
  const deadline = validateDateOnly(input.deadline, 'Deadline');

  const result = await query(
    `INSERT INTO projects
      (client_id, name, slug, description, requirements, status, priority, tech_stack, project_path, price, deadline)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      clientId,
      name,
      slug,
      description,
      requirements,
      status,
      priority,
      toJsonParam(techStack),
      projectPath,
      price,
      deadline ?? null,
    ],
  );

  // Pastikan folder dan file awal proyek benar-benar dibuat di disk (mis. Documents/AI Web Developer Projects).
  try {
    await ensureProjectStarterFiles(
      {
        id: result.insertId,
        client_id: clientId,
        name,
        slug,
        description,
        requirements,
        status,
      },
      { actor: 'orchestrator' },
    );
  } catch (error) {
    await query('DELETE FROM projects WHERE id = ?', [result.insertId]).catch(() => {});
    throw error;
  }

  if (request) {
    const nextRequestStatus = ['new', 'reviewed'].includes(request.status) ? 'approved' : request.status;
    await query('UPDATE project_requests SET project_id = ?, status = ? WHERE id = ?', [
      result.insertId,
      nextRequestStatus,
      request.id,
    ]);
  }

  return getProjectById(result.insertId);
}

export async function getProjectById(id) {
  const rows = await query(`${PROJECT_SELECT} WHERE p.id = ?`, [id]);
  if (!rows.length) throw notFound('Proyek');
  return normalizeProject(rows[0]);
}

export async function listProjects(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.client_id) {
    where.push('p.client_id = ?');
    params.push(Number(filters.client_id));
  }
  if (filters.status) {
    if (!PROJECT_STATUSES.includes(filters.status)) throw badRequest('Status proyek tidak valid.');
    where.push('p.status = ?');
    params.push(filters.status);
  }
  if (filters.deployment_status) {
    if (!DEPLOYMENT_STATUSES.includes(filters.deployment_status)) throw badRequest('Status deployment tidak valid.');
    where.push('p.deployment_status = ?');
    params.push(filters.deployment_status);
  }
  if (filters.search) {
    where.push('(p.name LIKE ? OR p.slug LIKE ? OR c.name LIKE ? OR c.business_name LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await query(`SELECT COUNT(*) AS total FROM projects p JOIN clients c ON c.id = p.client_id ${whereSql}`, params))[0]
      .total,
  );
  const rows = await query(
    `SELECT p.*, c.name AS client_name, c.business_name, c.wa_phone, c.email AS client_email
     FROM projects p JOIN clients c ON c.id = p.client_id
     ${whereSql}
     ORDER BY p.updated_at DESC, p.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items: rows.map(normalizeProject), meta: meta(total) };
}

export async function updateProject(id, input = {}) {
  const current = await getProjectById(id);
  const picked = pickDefined(input, [
    'name',
    'description',
    'requirements',
    'status',
    'priority',
    'tech_stack',
    'repo_url',
    'repo_name',
    'live_url',
    'staging_url',
    'price',
    'deadline',
  ]);
  const updates = {};

  if (picked.name !== undefined) updates.name = requireString(picked.name, 'Nama proyek', { min: 3, max: 180 });
  if (picked.description !== undefined) updates.description = optionalString(picked.description, 'Deskripsi', { max: 10000 });
  if (picked.requirements !== undefined) {
    updates.requirements = optionalString(picked.requirements, 'Kebutuhan', { max: 10000 });
  }
  if (picked.status !== undefined) {
    if (!PROJECT_STATUSES.includes(picked.status)) throw badRequest('Status proyek tidak valid.');
    updates.status = picked.status;
    if (picked.status === 'in_progress' && !current.started_at) updates.started_at = new Date();
    if (picked.status === 'completed') updates.completed_at = new Date();
  }
  if (picked.priority !== undefined) {
    if (!PROJECT_PRIORITIES.includes(picked.priority)) throw badRequest('Prioritas proyek tidak valid.');
    updates.priority = picked.priority;
  }
  if (picked.tech_stack !== undefined) {
    if (!Array.isArray(picked.tech_stack)) throw badRequest('tech_stack harus berupa array.');
    updates.tech_stack = toJsonParam(picked.tech_stack.map(String).slice(0, 30));
  }
  for (const [field, label] of [
    ['repo_url', 'repo_url'],
    ['live_url', 'live_url'],
    ['staging_url', 'staging_url'],
  ]) {
    if (picked[field] !== undefined) updates[field] = validateOptionalUrl(picked[field], label);
  }
  if (picked.repo_name !== undefined) updates.repo_name = optionalString(picked.repo_name, 'repo_name', { max: 160 });
  if (picked.price !== undefined) {
    if (picked.price === null || picked.price === '') updates.price = null;
    else {
      const price = Number(picked.price);
      if (!Number.isFinite(price) || price < 0) throw badRequest('Harga proyek tidak valid.');
      updates.price = price;
    }
  }
  if (picked.deadline !== undefined) updates.deadline = validateDateOnly(picked.deadline, 'Deadline');

  const keys = Object.keys(updates);
  if (!keys.length) return current;
  await query(`UPDATE projects SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((key) => updates[key]),
    id,
  ]);
  return getProjectById(id);
}

export async function cancelProject(id) {
  await getProjectById(id);
  await query("UPDATE projects SET status = 'cancelled' WHERE id = ?", [id]);
  return getProjectById(id);
}

export async function getProjectDetail(id) {
  const project = await getProjectById(id);
  const [files, reports, tasks, activities] = await Promise.all([
    query('SELECT * FROM project_files WHERE project_id = ? ORDER BY file_path ASC', [id]),
    query('SELECT * FROM project_reports WHERE project_id = ? ORDER BY id DESC LIMIT 20', [id]).then((rows) =>
      rows.map((row) => ({ ...row, metadata: parseJson(row.metadata, null) })),
    ),
    query(
      `SELECT t.*, (SELECT COUNT(*) FROM maintenance_logs l WHERE l.task_id = t.id) AS total_logs
       FROM maintenance_tasks t WHERE t.project_id = ? ORDER BY t.id DESC`,
      [id],
    ).then((rows) => rows.map((row) => ({ ...row, config: parseJson(row.config, {}) }))),
    query('SELECT * FROM ai_activity_logs WHERE project_id = ? ORDER BY id DESC LIMIT 20', [id]).then((rows) =>
      rows.map((row) => ({ ...row, input: parseJson(row.input, null), output: parseJson(row.output, null) })),
    ),
  ]);
  return {
    ...project,
    project_dir: getProjectAbsolutePath(project),
    files,
    reports,
    maintenance_tasks: tasks,
    recent_activities: activities,
  };
}
