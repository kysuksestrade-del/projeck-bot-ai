import { parseId } from '../utils/helpers.js';
import {
  createTask,
  deleteTask,
  getLogById,
  getTaskById,
  getUpcomingTasks,
  listLogs,
  listTasks,
  runTask,
  updateTask,
} from '../services/maintenanceService.js';
import { getSchedulerStatus } from '../services/schedulerService.js';

export async function listTasksHandler(req, res) {
  const result = await listTasks(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function createTaskHandler(req, res) {
  const task = await createTask(req.body);
  res.status(201).json({ success: true, message: 'Tugas maintenance berhasil dibuat.', data: task });
}

export async function taskDetail(req, res) {
  const task = await getTaskById(parseId(req.params.id, 'ID tugas maintenance'));
  res.json({ success: true, data: task });
}

export async function updateTaskHandler(req, res) {
  const task = await updateTask(parseId(req.params.id, 'ID tugas maintenance'), req.body);
  res.json({ success: true, message: 'Tugas maintenance berhasil diperbarui.', data: task });
}

export async function deleteTaskHandler(req, res) {
  await deleteTask(parseId(req.params.id, 'ID tugas maintenance'));
  res.json({ success: true, message: 'Tugas maintenance berhasil dihapus.' });
}

export async function runTaskHandler(req, res) {
  const id = parseId(req.params.id, 'ID tugas maintenance');
  const result = await runTask(id, { trigger: 'manual' });
  res.json({
    success: true,
    message:
      result.status === 'success'
        ? 'Tugas maintenance selesai dan seluruh pemeriksaan lulus.'
        : result.status === 'warning'
          ? 'Tugas maintenance selesai dengan peringatan.'
          : 'Tugas maintenance selesai, namun ada pemeriksaan yang gagal. Lihat log dan laporan.',
    data: result,
  });
}

export async function upcomingHandler(req, res) {
  const tasks = await getUpcomingTasks(req.query.limit);
  res.json({ success: true, data: tasks, scheduler: getSchedulerStatus() });
}

export async function listLogsHandler(req, res) {
  const result = await listLogs(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function logDetail(req, res) {
  const log = await getLogById(parseId(req.params.id, 'ID log maintenance'));
  res.json({ success: true, data: log });
}
