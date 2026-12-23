import { query } from '../config/database.js';
import {
  badRequest,
  conflict,
  notFound,
} from '../utils/errors.js';
import {
  isUniqueViolation,
  isValidEmail,
  normalizePhone,
  optionalString,
  parsePagination,
  pickDefined,
} from '../utils/helpers.js';

const CLIENT_STATUSES = ['active', 'inactive', 'blocked'];
const CLIENT_FIELDS = ['wa_phone', 'name', 'business_name', 'email', 'notes', 'status'];

function validatePhone(rawPhone) {
  const phone = normalizePhone(rawPhone);
  if (!/^\d{8,15}$/.test(phone)) {
    throw badRequest('Nomor WhatsApp tidak valid. Gunakan 8–15 digit (contoh 081234567890 atau 6281234567890).');
  }
  return phone;
}

function validateEmail(email) {
  if (email === null || email === undefined || email === '') return null;
  if (!isValidEmail(email)) throw badRequest('Format email tidak valid.');
  return String(email).trim().toLowerCase();
}

async function findClientByPhoneRow(phone) {
  const rows = await query('SELECT * FROM clients WHERE wa_phone = ? LIMIT 1', [phone]);
  return rows[0] ?? null;
}

export async function findOrCreateClientByPhone(rawPhone, profileName = null) {
  const phone = validatePhone(rawPhone);
  let client = await findClientByPhoneRow(phone);

  if (client) {
    const cleanName = optionalString(profileName, 'Nama', { max: 120 });
    if (!client.name && cleanName) {
      await query('UPDATE clients SET name = ? WHERE id = ?', [cleanName, client.id]);
      client = await findClientByPhoneRow(phone);
    }
    return client;
  }

  const cleanName = optionalString(profileName, 'Nama', { max: 120 });
  try {
    const result = await query('INSERT INTO clients (wa_phone, name, status) VALUES (?, ?, ?)', [
      phone,
      cleanName,
      'active',
    ]);
    return findClientByPhoneRow(phone) ?? (await getClientById(result.insertId));
  } catch (error) {
    if (isUniqueViolation(error)) return findClientByPhoneRow(phone);
    throw error;
  }
}

export async function listClients(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.status) {
    if (!CLIENT_STATUSES.includes(filters.status)) throw badRequest('Status client tidak valid.');
    where.push('c.status = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    where.push('(c.name LIKE ? OR c.business_name LIKE ? OR c.wa_phone LIKE ? OR c.email LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number((await query(`SELECT COUNT(*) AS total FROM clients c ${whereSql}`, params))[0].total);
  const items = await query(
    `SELECT c.*,
       (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS total_projects,
       (SELECT COUNT(*) FROM conversations cv WHERE cv.client_id = c.id) AS total_conversations,
       (SELECT COUNT(*) FROM project_requests r WHERE r.client_id = c.id) AS total_requests
     FROM clients c
     ${whereSql}
     ORDER BY c.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );

  return { items, meta: meta(total) };
}

export async function getClientById(id) {
  const rows = await query(
    `SELECT c.*,
       (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS total_projects,
       (SELECT COUNT(*) FROM conversations cv WHERE cv.client_id = c.id) AS total_conversations,
       (SELECT COUNT(*) FROM project_requests r WHERE r.client_id = c.id) AS total_requests
     FROM clients c WHERE c.id = ?`,
    [id],
  );
  if (!rows.length) throw notFound('Client');
  return rows[0];
}

export async function createClient(input = {}) {
  const waPhone = validatePhone(input.wa_phone);
  const data = {
    wa_phone: waPhone,
    name: optionalString(input.name, 'Nama', { max: 120 }),
    business_name: optionalString(input.business_name, 'Nama bisnis', { max: 160 }),
    email: validateEmail(input.email),
    notes: optionalString(input.notes, 'Catatan', { max: 5000 }),
    status: input.status && CLIENT_STATUSES.includes(input.status) ? input.status : 'active',
  };
  if (input.status && !CLIENT_STATUSES.includes(input.status)) throw badRequest('Status client tidak valid.');

  try {
    const result = await query(
      'INSERT INTO clients (wa_phone, name, business_name, email, notes, status) VALUES (?, ?, ?, ?, ?, ?)',
      [data.wa_phone, data.name, data.business_name, data.email, data.notes, data.status],
    );
    return getClientById(result.insertId);
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('Nomor WhatsApp sudah terdaftar sebagai client.');
    throw error;
  }
}

export async function updateClient(id, input = {}) {
  await getClientById(id);
  const picked = pickDefined(input, CLIENT_FIELDS);
  const updates = {};
  const params = [];

  if (picked.wa_phone !== undefined) updates.wa_phone = validatePhone(picked.wa_phone);
  if (picked.name !== undefined) updates.name = optionalString(picked.name, 'Nama', { max: 120 });
  if (picked.business_name !== undefined) {
    updates.business_name = optionalString(picked.business_name, 'Nama bisnis', { max: 160 });
  }
  if (picked.email !== undefined) updates.email = validateEmail(picked.email);
  if (picked.notes !== undefined) updates.notes = optionalString(picked.notes, 'Catatan', { max: 5000 });
  if (picked.status !== undefined) {
    if (!CLIENT_STATUSES.includes(picked.status)) throw badRequest('Status client tidak valid.');
    updates.status = picked.status;
  }

  const keys = Object.keys(updates);
  if (!keys.length) return getClientById(id);

  for (const key of keys) params.push(updates[key]);
  params.push(id);

  try {
    await query(`UPDATE clients SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, params);
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('Nomor WhatsApp sudah dipakai client lain.');
    throw error;
  }
  return getClientById(id);
}

export async function deactivateClient(id) {
  await getClientById(id);
  await query("UPDATE clients SET status = 'inactive' WHERE id = ?", [id]);
  return getClientById(id);
}

export async function getClientProjects(clientId) {
  await getClientById(clientId);
  return query(
    `SELECT id, name, slug, status, priority, deployment_status, staging_url, live_url, repo_url, created_at, updated_at
     FROM projects WHERE client_id = ? ORDER BY id DESC`,
    [clientId],
  );
}
