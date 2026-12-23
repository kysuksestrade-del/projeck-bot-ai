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
import { getClientById } from './clientService.js';

const CONVERSATION_STATUSES = ['open', 'pending', 'closed'];
const CHANNELS = ['whatsapp', 'dashboard', 'system'];
const MESSAGE_DIRECTIONS = ['inbound', 'outbound'];
const SENDER_TYPES = ['client', 'ai', 'admin', 'system'];
const MESSAGE_STATUSES = ['received', 'queued', 'sent', 'delivered', 'read', 'failed'];

function normalizeMessage(row) {
  return { ...row, metadata: parseJson(row.metadata, null) };
}

export async function findOrCreateOpenConversation(clientId, channel = 'whatsapp', subject = null) {
  const rows = await query(
    `SELECT * FROM conversations
     WHERE client_id = ? AND channel = ? AND status IN ('open', 'pending')
     ORDER BY id DESC LIMIT 1`,
    [clientId, channel],
  );
  if (rows.length) return rows[0];

  const result = await query('INSERT INTO conversations (client_id, channel, subject, status) VALUES (?, ?, ?, ?)', [
    clientId,
    channel,
    optionalString(subject, 'Subjek', { max: 200 }),
    'open',
  ]);
  return getConversationById(result.insertId);
}

export async function createConversation(input = {}) {
  const clientId = Number(input.client_id);
  if (!Number.isSafeInteger(clientId) || clientId <= 0) throw badRequest('client_id wajib diisi.');
  await getClientById(clientId);
  const channel = input.channel || 'whatsapp';
  if (!CHANNELS.includes(channel)) throw badRequest('Channel percakapan tidak valid.');
  const subject = optionalString(input.subject, 'Subjek', { max: 200 });
  const result = await query('INSERT INTO conversations (client_id, channel, subject, status) VALUES (?, ?, ?, ?)', [
    clientId,
    channel,
    subject,
    'open',
  ]);
  return getConversationById(result.insertId);
}

export async function listConversations(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.client_id) {
    where.push('cv.client_id = ?');
    params.push(Number(filters.client_id));
  }
  if (filters.status) {
    if (!CONVERSATION_STATUSES.includes(filters.status)) throw badRequest('Status percakapan tidak valid.');
    where.push('cv.status = ?');
    params.push(filters.status);
  }
  if (filters.channel) {
    if (!CHANNELS.includes(filters.channel)) throw badRequest('Channel percakapan tidak valid.');
    where.push('cv.channel = ?');
    params.push(filters.channel);
  }
  if (filters.search) {
    where.push('(cl.name LIKE ? OR cl.wa_phone LIKE ? OR cl.business_name LIKE ? OR cv.subject LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await query(`SELECT COUNT(*) AS total FROM conversations cv JOIN clients cl ON cl.id = cv.client_id ${whereSql}`, params))[0]
      .total,
  );
  const items = await query(
    `SELECT cv.*, cl.name AS client_name, cl.business_name, cl.wa_phone,
       (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = cv.id) AS message_count,
       (SELECT m.content FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.id DESC LIMIT 1) AS last_message,
       (SELECT m.direction FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.id DESC LIMIT 1) AS last_direction
     FROM conversations cv
     JOIN clients cl ON cl.id = cv.client_id
     ${whereSql}
     ORDER BY COALESCE(cv.last_message_at, cv.created_at) DESC, cv.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items, meta: meta(total) };
}

export async function getConversationById(id) {
  const rows = await query(
    `SELECT cv.*, cl.name AS client_name, cl.business_name, cl.wa_phone, cl.email AS client_email
     FROM conversations cv JOIN clients cl ON cl.id = cv.client_id
     WHERE cv.id = ?`,
    [id],
  );
  if (!rows.length) throw notFound('Percakapan');
  return rows[0];
}

export async function getConversationWithMessages(id) {
  const conversation = await getConversationById(id);
  const messages = await listMessagesByConversation(id);
  return { ...conversation, messages };
}

export async function updateConversation(id, input = {}) {
  await getConversationById(id);
  const picked = pickDefined(input, ['subject', 'status']);
  const updates = {};
  if (picked.subject !== undefined) updates.subject = optionalString(picked.subject, 'Subjek', { max: 200 });
  if (picked.status !== undefined) {
    if (!CONVERSATION_STATUSES.includes(picked.status)) throw badRequest('Status percakapan tidak valid.');
    updates.status = picked.status;
  }
  const keys = Object.keys(updates);
  if (!keys.length) return getConversationById(id);
  await query(`UPDATE conversations SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((key) => updates[key]),
    id,
  ]);
  return getConversationById(id);
}

export async function deleteConversation(id) {
  await getConversationById(id);
  await query('DELETE FROM conversations WHERE id = ?', [id]);
}

export async function findMessageByWaId(waMessageId) {
  if (!waMessageId) return null;
  const rows = await query('SELECT * FROM messages WHERE wa_message_id = ? LIMIT 1', [waMessageId]);
  return rows[0] ? normalizeMessage(rows[0]) : null;
}

export async function getMessageById(id) {
  const rows = await query('SELECT * FROM messages WHERE id = ?', [id]);
  if (!rows.length) throw notFound('Pesan');
  return normalizeMessage(rows[0]);
}

export async function addMessage({
  conversationId,
  clientId,
  direction,
  senderType,
  messageType = 'text',
  content,
  waMessageId = null,
  status = null,
  metadata = null,
}) {
  if (!MESSAGE_DIRECTIONS.includes(direction)) throw badRequest('Arah pesan tidak valid.');
  if (!SENDER_TYPES.includes(senderType)) throw badRequest('Pengirim pesan tidak valid.');
  const text = requireString(content, 'Isi pesan', { min: 1, max: 20000 });
  const finalStatus = status || (direction === 'inbound' ? 'received' : 'queued');
  if (!MESSAGE_STATUSES.includes(finalStatus)) throw badRequest('Status pesan tidak valid.');

  const result = await query(
    `INSERT INTO messages
      (conversation_id, client_id, direction, sender_type, message_type, content, wa_message_id, status, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      conversationId,
      clientId,
      direction,
      senderType,
      messageType,
      text,
      waMessageId || null,
      finalStatus,
      toJsonParam(metadata),
    ],
  );
  await query('UPDATE conversations SET last_message_at = CURRENT_TIMESTAMP WHERE id = ?', [conversationId]);
  return getMessageById(result.insertId);
}

export async function updateMessageStatusByWaId(waMessageId, status) {
  if (!waMessageId || !MESSAGE_STATUSES.includes(status)) return false;
  const result = await query('UPDATE messages SET status = ? WHERE wa_message_id = ?', [status, waMessageId]);
  return result.affectedRows > 0;
}

export async function listMessagesByConversation(conversationId) {
  await getConversationById(conversationId);
  const rows = await query('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC', [conversationId]);
  return rows.map(normalizeMessage);
}

export async function listMessages(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  for (const field of ['conversation_id', 'client_id', 'direction', 'sender_type', 'status']) {
    if (filters[field] !== undefined && filters[field] !== '') {
      where.push(`m.${field} = ?`);
      params.push(filters[field]);
    }
  }
  if (filters.search) {
    where.push('m.content LIKE ?');
    params.push(`%${filters.search}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number((await query(`SELECT COUNT(*) AS total FROM messages m ${whereSql}`, params))[0].total);
  const rows = await query(
    `SELECT m.*, cl.name AS client_name, cl.wa_phone
     FROM messages m JOIN clients cl ON cl.id = m.client_id
     ${whereSql}
     ORDER BY m.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items: rows.map(normalizeMessage), meta: meta(total) };
}
