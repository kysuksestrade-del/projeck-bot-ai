import { parseId } from '../utils/helpers.js';
import {
  createClient,
  deactivateClient,
  getClientById,
  getClientProjects,
  listClients,
  updateClient,
} from '../services/clientService.js';

export async function list(req, res) {
  const result = await listClients(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function create(req, res) {
  const client = await createClient(req.body);
  res.status(201).json({ success: true, message: 'Client berhasil dibuat.', data: client });
}

export async function detail(req, res) {
  const client = await getClientById(parseId(req.params.id, 'ID client'));
  res.json({ success: true, data: client });
}

export async function update(req, res) {
  const client = await updateClient(parseId(req.params.id, 'ID client'), req.body);
  res.json({ success: true, message: 'Client berhasil diperbarui.', data: client });
}

export async function remove(req, res) {
  const client = await deactivateClient(parseId(req.params.id, 'ID client'));
  res.json({
    success: true,
    message: 'Client dinonaktifkan (data dan riwayat tetap tersimpan, tidak dihapus permanen).',
    data: client,
  });
}

export async function projects(req, res) {
  const listProjects = await getClientProjects(parseId(req.params.id, 'ID client'));
  res.json({ success: true, data: listProjects });
}
