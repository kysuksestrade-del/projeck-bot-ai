import { query } from '../config/database.js';
import { parsePagination, parseJson, truncate } from '../utils/helpers.js';
import { notFound } from '../utils/errors.js';

function serializePayload(value) {
  if (value === undefined || value === null) return null;
  try {
    const json = JSON.stringify(value, (key, val) => {
      if (typeof val === 'string' && val.length > 4000) {
        return `${val.slice(0, 4000)}…[dipotong]`;
      }
      return val;
    });
    if (json === undefined) return null;
    return json.length > 12000 ? JSON.stringify({ truncated: true, preview: json.slice(0, 11000) }) : json;
  } catch {
    return JSON.stringify({ error: 'Payload tidak dapat diserialisasi.' });
  }
}

export async function logActivity({
  projectId = null,
  clientId = null,
  conversationId = null,
  agent = 'system',
  action,
  toolName = null,
  status = 'info',
  input = null,
  output = null,
  summary = null,
  durationMs = 0,
}) {
  try {
    await query(
      `INSERT INTO ai_activity_logs
        (project_id, client_id, conversation_id, agent, action, tool_name, status, input, output, summary, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        projectId,
        clientId,
        conversationId,
        truncate(agent, 60),
        truncate(action, 100),
        toolName ? truncate(toolName, 100) : null,
        status,
        serializePayload(input),
        serializePayload(output),
        summary ? truncate(summary, 500) : null,
        Math.max(0, Math.round(Number(durationMs) || 0)),
      ],
    );
  } catch (error) {
    // Logging tidak boleh menggagalkan proses utama.
    console.error(`[activity-log] Gagal mencatat aktivitas "${action}": ${error.message}`);
  }
}

function normalizeActivity(row) {
  return { ...row, input: parseJson(row.input, null), output: parseJson(row.output, null) };
}

export async function listActivities(filters = {}) {
  const { page, limit, offset } = parsePagination(filters);
  const where = [];
  const params = [];

  for (const field of ['project_id', 'client_id', 'agent', 'status']) {
    if (filters[field] !== undefined && filters[field] !== '') {
      where.push(`a.${field} = ?`);
      params.push(filters[field]);
    }
  }
  if (filters.search) {
    where.push('(a.action LIKE ? OR a.tool_name LIKE ? OR a.summary LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countRows = await query(`SELECT COUNT(*) AS total FROM ai_activity_logs a ${whereSql}`, params);
  const total = Number(countRows[0].total);
  const rows = await query(
    `SELECT a.*, p.name AS project_name, c.name AS client_name
     FROM ai_activity_logs a
     LEFT JOIN projects p ON p.id = a.project_id
     LEFT JOIN clients c ON c.id = a.client_id
     ${whereSql}
     ORDER BY a.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );

  return { items: rows.map(normalizeActivity), meta: parsePagination(filters).meta(total) };
}

export async function getActivityById(id) {
  const rows = await query(
    `SELECT a.*, p.name AS project_name, c.name AS client_name
     FROM ai_activity_logs a
     LEFT JOIN projects p ON p.id = a.project_id
     LEFT JOIN clients c ON c.id = a.client_id
     WHERE a.id = ?`,
    [id],
  );
  if (!rows.length) throw notFound('Aktivitas AI');
  return normalizeActivity(rows[0]);
}
