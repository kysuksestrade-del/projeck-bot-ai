import { parseId } from '../utils/helpers.js';
import { getActivityById, listActivities } from '../services/activityLogService.js';
import {
  createReport,
  deleteReport,
  getReportById,
  listReports,
  updateReport,
} from '../services/reportService.js';
import { getProjectFileById, listProjectFiles } from '../services/projectFileService.js';

export async function listActivitiesHandler(req, res) {
  const result = await listActivities(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function activityDetail(req, res) {
  const activity = await getActivityById(parseId(req.params.id, 'ID aktivitas'));
  res.json({ success: true, data: activity });
}

export async function listReportsHandler(req, res) {
  const result = await listReports(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function reportDetail(req, res) {
  const report = await getReportById(parseId(req.params.id, 'ID laporan'));
  res.json({ success: true, data: report });
}

export async function createReportHandler(req, res) {
  const report = await createReport(req.body);
  res.status(201).json({ success: true, message: 'Laporan berhasil dibuat.', data: report });
}

export async function updateReportHandler(req, res) {
  const report = await updateReport(parseId(req.params.id, 'ID laporan'), req.body);
  res.json({ success: true, message: 'Laporan berhasil diperbarui.', data: report });
}

export async function deleteReportHandler(req, res) {
  await deleteReport(parseId(req.params.id, 'ID laporan'));
  res.json({ success: true, message: 'Laporan berhasil dihapus.' });
}

export async function listProjectFilesHandler(req, res) {
  const result = await listProjectFiles(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function projectFileDetail(req, res) {
  const file = await getProjectFileById(parseId(req.params.id, 'ID file proyek'));
  res.json({ success: true, data: file });
}
