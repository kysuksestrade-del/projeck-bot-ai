import { query } from '../config/database.js';
import { badRequest, notFound } from '../utils/errors.js';
import { isValidEmail, truncate } from '../utils/helpers.js';
import { createRequest } from '../services/projectRequestService.js';
import { logActivity } from '../services/activityLogService.js';

const SLUG_PATTERN = /^[a-z0-9-]+$/;

/**
 * Menerima pesan dari formulir kontak website hasil generate (pratinjau).
 * Pesan dicatat sebagai project_request pada proyek terkait agar admin bisa menindaklanjuti.
 */
export async function submitPreviewContact(req, res) {
  const slug = String(req.params.slug || '');
  if (!SLUG_PATTERN.test(slug) || slug.length > 100) throw badRequest('Slug proyek tidak valid.');

  const rows = await query('SELECT id, client_id, name, slug, status FROM projects WHERE slug = ? LIMIT 1', [slug]);
  if (!rows.length) throw notFound('Proyek');
  const project = rows[0];
  if (project.status === 'cancelled') throw badRequest('Website proyek ini sudah tidak aktif.');

  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  const errors = [];
  if (name.length < 2 || name.length > 100) errors.push('Nama wajib diisi (2-100 karakter).');
  if (!isValidEmail(email) || email.length > 190) errors.push('Email tidak valid.');
  if (message.length < 10 || message.length > 2000) errors.push('Pesan wajib diisi (10-2000 karakter).');
  if (errors.length) throw badRequest(errors.join(' '), errors);

  const requestText = `Pesan dari formulir kontak website "${project.name}".\n\nNama: ${name}\nEmail: ${email}\n\nPesan:\n${message}`;
  const request = await createRequest({
    client_id: project.client_id,
    project_id: project.id,
    title: truncate(`Pesan website dari ${name}: ${message.replace(/\s+/g, ' ')}`, 180),
    request_text: requestText,
    category: 'question',
    priority: 'medium',
    source: 'website',
  });

  await logActivity({
    projectId: project.id,
    clientId: project.client_id,
    agent: 'website_form',
    action: 'preview_contact_message',
    status: 'info',
    input: { project_slug: slug, name },
    output: { request_id: request.id },
    summary: `Pesan kontak baru dari ${name} melalui website ${project.name}.`,
  });

  res.status(201).json({
    success: true,
    message: 'Pesan berhasil dikirim dan akan segera ditindaklanjuti.',
    data: { request_id: request.id, created_at: request.created_at },
  });
}
