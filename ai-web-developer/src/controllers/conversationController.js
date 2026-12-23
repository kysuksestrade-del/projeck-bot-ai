import { parseId } from '../utils/helpers.js';
import {
  createConversation,
  deleteConversation,
  getConversationWithMessages,
  listConversations,
  listMessages,
  listMessagesByConversation,
  updateConversation,
} from '../services/conversationService.js';
import { sendManualReply } from '../services/whatsappService.js';

export async function list(req, res) {
  const result = await listConversations(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function create(req, res) {
  const conversation = await createConversation(req.body);
  res.status(201).json({ success: true, message: 'Percakapan berhasil dibuat.', data: conversation });
}

export async function detail(req, res) {
  const conversation = await getConversationWithMessages(parseId(req.params.id, 'ID percakapan'));
  res.json({ success: true, data: conversation });
}

export async function update(req, res) {
  const conversation = await updateConversation(parseId(req.params.id, 'ID percakapan'), req.body);
  res.json({ success: true, message: 'Percakapan berhasil diperbarui.', data: conversation });
}

export async function remove(req, res) {
  const id = parseId(req.params.id, 'ID percakapan');
  await deleteConversation(id);
  res.json({ success: true, message: 'Percakapan beserta pesannya berhasil dihapus.' });
}

export async function messages(req, res) {
  const conversationId = parseId(req.params.id, 'ID percakapan');
  const items = await listMessagesByConversation(conversationId);
  res.json({ success: true, data: items });
}

export async function sendMessage(req, res) {
  const conversationId = parseId(req.params.id, 'ID percakapan');
  const result = await sendManualReply(conversationId, req.body);
  res.status(201).json({
    success: true,
    message: result.delivery.dryRun
      ? 'Balasan admin disimpan sebagai pesan keluar (mode dry-run, belum dikirim ke Meta).'
      : result.delivery.sent
        ? 'Balasan admin terkirim ke WhatsApp client.'
        : 'Balasan admin tersimpan namun gagal dikirim ke Meta.',
    data: result,
  });
}

export async function allMessages(req, res) {
  const result = await listMessages(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}
