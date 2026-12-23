import axios from 'axios';
import config from '../config/env.js';
import { pingDatabase, query } from '../config/database.js';
import { badRequest, notFound } from '../utils/errors.js';
import { validateOutboundUrl } from '../utils/outboundUrl.js';
import {
  parseJson,
  parsePagination,
  pickDefined,
  requireString,
  toJsonParam,
  truncate,
} from '../utils/helpers.js';
import { createBackup } from './backupService.js';
import { getProjectById } from './projectService.js';
import { isAiEnabled } from './openaiService.js';
import { executeProjectFix } from '../agents/developerAgent.js';
import { createReport } from './reportService.js';
import { logActivity } from './activityLogService.js';
import { sendProjectUpdate } from './whatsappService.js';

export const TASK_TYPES = [
  'health_check',
  'error_check',
  'database_check',
  'api_check',
  'performance_check',
  'bug_fix',
  'backup',
  'full_check',
];
export const TASK_FREQUENCIES = ['hourly', 'daily', 'weekly', 'monthly', 'manual'];

function coerceBoolean(value, fallback) {
  if (value === undefined) return fallback;
  if (value === true || value === 1 || value === '1' || value === 'true' || value === 'on') return true;
  if (value === false || value === 0 || value === '0' || value === 'false' || value === 'off') return false;
  throw badRequest('Nilai boolean tidak valid.');
}

function normalizeConfig(value) {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object');
      return parsed;
    } catch {
      throw badRequest('config harus berupa objek JSON yang valid.');
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) throw badRequest('config harus berupa objek JSON.');
  return value;
}

export function computeNextRun(frequency, from = new Date()) {
  const base = new Date(from.getTime());
  switch (frequency) {
    case 'hourly':
      return new Date(base.getTime() + 60 * 60 * 1000);
    case 'daily':
      return new Date(base.getTime() + 24 * 60 * 60 * 1000);
    case 'weekly':
      return new Date(base.getTime() + 7 * 24 * 60 * 60 * 1000);
    case 'monthly': {
      const day = base.getUTCDate();
      const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 1, base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds()));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(day, lastDay));
      return target;
    }
    case 'manual':
    default:
      return null;
  }
}

function normalizeTask(row) {
  if (!row) return row;
  return { ...row, config: parseJson(row.config, {}), is_active: Boolean(row.is_active) };
}

function normalizeLog(row) {
  if (!row) return row;
  return { ...row, details: parseJson(row.details, null) };
}

const TASK_SELECT = `
  SELECT t.*, p.name AS project_name, p.slug AS project_slug, p.client_id, p.status AS project_status,
         p.staging_url, p.live_url
  FROM maintenance_tasks t JOIN projects p ON p.id = t.project_id
`;

export async function createTask(input = {}) {
  const projectId = Number(input.project_id);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) throw badRequest('project_id wajib diisi.');
  await getProjectById(projectId);

  const title = requireString(input.title, 'Judul tugas', { min: 3, max: 180 });
  const taskType = input.task_type || 'full_check';
  if (!TASK_TYPES.includes(taskType)) throw badRequest('task_type tidak valid.');
  const frequency = input.frequency || 'daily';
  if (!TASK_FREQUENCIES.includes(frequency)) throw badRequest('frequency tidak valid.');
  const isActive = coerceBoolean(input.is_active, true);
  const taskConfig = normalizeConfig(input.config);
  const nextRunAt = isActive && frequency !== 'manual' ? computeNextRun(frequency) : null;

  const result = await query(
    `INSERT INTO maintenance_tasks (project_id, title, task_type, frequency, next_run_at, is_active, config)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [projectId, title, taskType, frequency, nextRunAt, isActive ? 1 : 0, toJsonParam(taskConfig)],
  );
  return getTaskById(result.insertId);
}

export async function getTaskById(id) {
  const rows = await query(`${TASK_SELECT} WHERE t.id = ?`, [id]);
  if (!rows.length) throw notFound('Tugas maintenance');
  return normalizeTask(rows[0]);
}

export async function listTasks(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.project_id) {
    where.push('t.project_id = ?');
    params.push(Number(filters.project_id));
  }
  if (filters.task_type) {
    if (!TASK_TYPES.includes(filters.task_type)) throw badRequest('task_type tidak valid.');
    where.push('t.task_type = ?');
    params.push(filters.task_type);
  }
  if (filters.is_active !== undefined && filters.is_active !== '') {
    where.push('t.is_active = ?');
    params.push(coerceBoolean(filters.is_active) ? 1 : 0);
  }
  if (filters.search) {
    where.push('(t.title LIKE ? OR p.name LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await query(`SELECT COUNT(*) AS total FROM maintenance_tasks t JOIN projects p ON p.id = t.project_id ${whereSql}`, params))[0]
      .total,
  );
  const rows = await query(
    `SELECT t.*, p.name AS project_name, p.slug AS project_slug, p.client_id, p.status AS project_status,
            p.staging_url, p.live_url,
            (SELECT COUNT(*) FROM maintenance_logs l WHERE l.task_id = t.id) AS total_logs
     FROM maintenance_tasks t JOIN projects p ON p.id = t.project_id
     ${whereSql}
     ORDER BY t.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items: rows.map(normalizeTask), meta: meta(total) };
}

export async function updateTask(id, input = {}) {
  const current = await getTaskById(id);
  const picked = pickDefined(input, ['title', 'task_type', 'frequency', 'config', 'is_active']);
  const updates = {};

  if (picked.title !== undefined) updates.title = requireString(picked.title, 'Judul tugas', { min: 3, max: 180 });
  if (picked.task_type !== undefined) {
    if (!TASK_TYPES.includes(picked.task_type)) throw badRequest('task_type tidak valid.');
    updates.task_type = picked.task_type;
  }
  if (picked.frequency !== undefined) {
    if (!TASK_FREQUENCIES.includes(picked.frequency)) throw badRequest('frequency tidak valid.');
    updates.frequency = picked.frequency;
  }
  if (picked.config !== undefined) updates.config = toJsonParam(normalizeConfig(picked.config));
  if (picked.is_active !== undefined) updates.is_active = coerceBoolean(picked.is_active) ? 1 : 0;

  if (picked.frequency !== undefined || picked.is_active !== undefined) {
    const activeNow = picked.is_active !== undefined ? Boolean(updates.is_active) : current.is_active;
    const frequencyNow = picked.frequency ?? current.frequency;
    updates.next_run_at = activeNow && frequencyNow !== 'manual' ? computeNextRun(frequencyNow) : null;
  }

  const keys = Object.keys(updates);
  if (!keys.length) return current;
  await query(`UPDATE maintenance_tasks SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((key) => updates[key]),
    id,
  ]);
  return getTaskById(id);
}

export async function deleteTask(id) {
  await getTaskById(id);
  await query('DELETE FROM maintenance_tasks WHERE id = ?', [id]);
}

export async function getUpcomingTasks(limit = 10) {
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 50);
  const rows = await query(
    `${TASK_SELECT}
     WHERE t.is_active = 1 AND t.next_run_at IS NOT NULL
     ORDER BY t.next_run_at ASC LIMIT ${safeLimit}`,
  );
  return rows.map(normalizeTask);
}

export async function getDueTasks(now = new Date()) {
  const rows = await query(
    `${TASK_SELECT}
     WHERE t.is_active = 1 AND t.next_run_at IS NOT NULL AND t.next_run_at <= ? AND t.frequency <> 'manual'
     ORDER BY t.next_run_at ASC LIMIT 20`,
    [now],
  );
  return rows.map(normalizeTask);
}

export async function getLogById(id) {
  const rows = await query(
    `SELECT l.*, t.title AS task_title, t.task_type, p.name AS project_name, p.slug AS project_slug
     FROM maintenance_logs l
     JOIN maintenance_tasks t ON t.id = l.task_id
     JOIN projects p ON p.id = l.project_id
     WHERE l.id = ?`,
    [id],
  );
  if (!rows.length) throw notFound('Log maintenance');
  return normalizeLog(rows[0]);
}

export async function listLogs(filters = {}) {
  const { limit, offset, meta } = parsePagination(filters);
  const where = [];
  const params = [];

  if (filters.task_id) {
    where.push('l.task_id = ?');
    params.push(Number(filters.task_id));
  }
  if (filters.project_id) {
    where.push('l.project_id = ?');
    params.push(Number(filters.project_id));
  }
  if (filters.status) {
    where.push('l.status = ?');
    params.push(filters.status);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number((await query(`SELECT COUNT(*) AS total FROM maintenance_logs l ${whereSql}`, params))[0].total);
  const rows = await query(
    `SELECT l.*, t.title AS task_title, t.task_type, p.name AS project_name, p.slug AS project_slug
     FROM maintenance_logs l
     JOIN maintenance_tasks t ON t.id = l.task_id
     JOIN projects p ON p.id = l.project_id
     ${whereSql}
     ORDER BY l.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items: rows.map(normalizeLog), meta: meta(total) };
}

async function httpCheck(url) {
  const startedAt = Date.now();
  try {
    await validateOutboundUrl(url);
  } catch (error) {
    return {
      ok: false,
      status: null,
      response_time_ms: Date.now() - startedAt,
      error: `URL tujuan ditolak: ${error.message}`,
    };
  }
  try {
    const response = await axios.get(url, {
      timeout: 10000,
      // Redirect tidak diikuti agar tidak bisa dipakai memantul ke alamat internal.
      maxRedirects: 0,
      validateStatus: () => true,
      headers: { 'User-Agent': 'AIWD-Maintenance/1.0' },
    });
    return {
      ok: response.status >= 200 && response.status < 400,
      status: response.status,
      response_time_ms: Date.now() - startedAt,
      error: response.status >= 200 && response.status < 400 ? null : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      response_time_ms: Date.now() - startedAt,
      error: error.message,
    };
  }
}

async function apiCheck(url) {
  const startedAt = Date.now();
  try {
    await validateOutboundUrl(url);
  } catch (error) {
    return {
      ok: false,
      status: null,
      api_status: null,
      response_time_ms: Date.now() - startedAt,
      error: `URL tujuan ditolak: ${error.message}`,
    };
  }
  try {
    const response = await axios.get(url, {
      timeout: 10000,
      maxRedirects: 0,
      validateStatus: () => true,
      headers: { 'User-Agent': 'AIWD-Maintenance/1.0', Accept: 'application/json' },
    });
    const body = response.data;
    let ok = response.status >= 200 && response.status < 300;
    let apiStatus = null;
    if (body && typeof body === 'object') {
      if ('success' in body && body.success !== true) ok = false;
      apiStatus = body?.data?.status ?? body?.status ?? null;
      if (apiStatus !== null && apiStatus !== 'ok') ok = false;
    } else {
      ok = false;
    }
    return {
      ok,
      status: response.status,
      api_status: apiStatus,
      response_time_ms: Date.now() - startedAt,
      error: ok ? null : `API tidak sehat (HTTP ${response.status}, status: ${apiStatus ?? 'tidak diketahui'})`,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      api_status: null,
      response_time_ms: Date.now() - startedAt,
      error: error.message,
    };
  }
}

async function databaseCheck() {
  try {
    const latencyMs = await pingDatabase();
    const rows = await query(
      'SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
      [config.db.name],
    );
    return { ok: true, response_time_ms: latencyMs, tables: Number(rows[0]?.total ?? 0), error: null };
  } catch (error) {
    return { ok: false, response_time_ms: null, tables: 0, error: error.message };
  }
}

function resolveUrls(project, taskConfig) {
  return {
    targetUrl:
      taskConfig.check_url ||
      project.live_url ||
      project.staging_url ||
      `${config.appBaseUrl}/preview/${project.slug}/`,
    apiUrl: taskConfig.api_url || `${config.appBaseUrl}/api/health`,
  };
}

function failedCheckNames(checks) {
  return checks.filter((check) => check.ok === false).map((check) => check.name).join(', ');
}

async function runAutoFix(project, task, trigger, checks, notifyClient) {
  const failedNow = checks.filter((check) => check.ok === false).map((check) => check.name).join(', ');
  if (!isAiEnabled()) {
    checks.push({
      name: 'auto_fix',
      ok: false,
      skipped: true,
      error: 'OPENAI_API_KEY belum dikonfigurasi; perbaikan otomatis dilewati.',
    });
    return;
  }
  const fix = await executeProjectFix(project.id, {
    issue: `Pemeriksaan maintenance "${task.title}" menemukan kegagalan pada: ${failedNow}. Periksa dan perbaiki agar seluruh pemeriksaan lulus.`,
    trigger,
    notify: notifyClient,
  });
  checks.push({
    name: 'auto_fix',
    ok: Boolean(fix.resolved),
    mode: fix.mode,
    report_id: fix.report_id ?? null,
    error: fix.resolved ? null : fix.error || fix.reason || 'Perbaikan otomatis belum berhasil.',
  });
}

async function executeChecks(task, project, trigger) {
  const taskConfig = task.config || {};
  const notifyClient = taskConfig.notify_client === true;
  const { targetUrl, apiUrl } = resolveUrls(project, taskConfig);
  const checks = [];

  if (task.task_type === 'health_check' || task.task_type === 'error_check') {
    const http = await httpCheck(targetUrl);
    checks.push({ name: task.task_type, ok: http.ok, url: targetUrl, ...http });
    return checks;
  }

  if (task.task_type === 'performance_check') {
    const maxMs = Number(taskConfig.max_response_ms) > 0 ? Number(taskConfig.max_response_ms) : 2000;
    const http = await httpCheck(targetUrl);
    const slow = http.ok && http.response_time_ms > maxMs;
    checks.push({
      name: 'performance_check',
      ok: http.ok,
      warning: slow,
      url: targetUrl,
      status: http.status,
      response_time_ms: http.response_time_ms,
      threshold_ms: maxMs,
      error: http.error,
      note: slow ? 'Waktu respons melebihi ambang batas.' : undefined,
    });
    return checks;
  }

  if (task.task_type === 'api_check') {
    const api = await apiCheck(apiUrl);
    checks.push({ name: 'api_check', url: apiUrl, ...api });
    return checks;
  }

  if (task.task_type === 'database_check') {
    const db = await databaseCheck();
    checks.push({ name: 'database_check', ...db });
    return checks;
  }

  if (task.task_type === 'backup') {
    const backup = await createBackup({ label: `task-${task.id}` });
    checks.push({
      name: 'backup',
      ok: true,
      file_name: backup.file_name,
      relative_path: backup.relative_path,
      size_bytes: backup.size_bytes,
      method: backup.method,
      warning: backup.warning ? `mysqldump gagal, memakai dump JavaScript: ${backup.warning}` : undefined,
      duration_ms: backup.duration_ms,
    });
    return checks;
  }

  if (task.task_type === 'bug_fix') {
    let issue = typeof taskConfig.issue === 'string' && taskConfig.issue.trim() ? taskConfig.issue.trim() : null;
    let requestId = taskConfig.request_id ?? null;
    if (!issue) {
      const rows = await query(
        `SELECT id, request_text FROM project_requests
         WHERE project_id = ? AND category = 'bug' AND status NOT IN ('completed', 'rejected')
         ORDER BY id DESC LIMIT 1`,
        [project.id],
      );
      if (rows.length) {
        issue = rows[0].request_text;
        requestId = rows[0].id;
      }
    }
    if (!issue) {
      checks.push({ name: 'bug_fix', ok: false, error: 'Tidak ada laporan bug terbuka atau config.issue untuk diperbaiki.' });
      return checks;
    }
    const fix = await executeProjectFix(project.id, {
      issue,
      request_id: requestId,
      trigger,
      notify: notifyClient,
    });
    checks.push({
      name: 'bug_fix',
      ok: Boolean(fix.resolved),
      mode: fix.mode,
      report_id: fix.report_id ?? null,
      error: fix.resolved ? null : fix.error || fix.reason || 'Perbaikan belum berhasil.',
      note: fix.resolved ? 'Bug berhasil diperbaiki dan lulus pengujian.' : 'Bug belum berhasil diperbaiki.',
    });
    return checks;
  }

  // full_check
  const maxMs = Number(taskConfig.max_response_ms) > 0 ? Number(taskConfig.max_response_ms) : 2000;
  const http = await httpCheck(targetUrl);
  checks.push({ name: 'health_check', url: targetUrl, ...http });
  checks.push({
    name: 'error_check',
    url: targetUrl,
    ok: http.ok,
    status: http.status,
    error: http.error,
  });
  const slow = http.ok && http.response_time_ms > maxMs;
  checks.push({
    name: 'performance_check',
    url: targetUrl,
    ok: http.ok,
    warning: slow,
    status: http.status,
    response_time_ms: http.response_time_ms,
    threshold_ms: maxMs,
    error: http.error,
    note: slow ? 'Waktu respons melebihi ambang batas.' : undefined,
  });

  const db = await databaseCheck();
  checks.push({ name: 'database_check', ...db });

  const api = await apiCheck(apiUrl);
  checks.push({ name: 'api_check', url: apiUrl, ...api });

  if (taskConfig.include_backup === true) {
    try {
      const backup = await createBackup({ label: `task-${task.id}` });
      checks.push({
        name: 'backup',
        ok: true,
        file_name: backup.file_name,
        relative_path: backup.relative_path,
        size_bytes: backup.size_bytes,
        method: backup.method,
        warning: backup.warning ? `mysqldump gagal, memakai dump JavaScript: ${backup.warning}` : undefined,
        duration_ms: backup.duration_ms,
      });
    } catch (error) {
      checks.push({ name: 'backup', ok: false, error: error.message });
    }
  }

  if (checks.some((check) => check.ok === false) && taskConfig.auto_fix === true) {
    await runAutoFix(project, task, trigger, checks, notifyClient);
  }

  return checks;
}

function formatCheckLine(check) {
  const label = check.ok === false ? 'GAGAL' : check.warning ? 'PERINGATAN' : 'LULUS';
  const parts = [];
  if (check.status !== undefined && check.status !== null) parts.push(`HTTP ${check.status}`);
  if (check.response_time_ms !== undefined && check.response_time_ms !== null) parts.push(`${check.response_time_ms} ms`);
  if (check.api_status) parts.push(`api=${check.api_status}`);
  if (check.tables !== undefined) parts.push(`${check.tables} tabel`);
  if (check.file_name) parts.push(`${check.file_name} (${check.size_bytes} byte, ${check.method})`);
  if (check.threshold_ms) parts.push(`ambang ${check.threshold_ms} ms`);
  if (check.mode) parts.push(`mode ${check.mode}`);
  if (check.url) parts.push(check.url);
  if (check.note) parts.push(check.note);
  if (check.error) parts.push(check.error);
  return `- [${label}] ${check.name}${parts.length ? ` — ${parts.join('; ')}` : ''}`;
}

function buildMaintenanceReportContent({ task, project, logId, status, summary, checks, trigger, finishedAt }) {
  return [
    `# Laporan Maintenance: ${task.title}`,
    '',
    '## Informasi',
    `- Proyek: ${project.name} (${project.slug})`,
    `- Jenis tugas: ${task.task_type}`,
    `- Frekuensi: ${task.frequency}`,
    `- Pemicu: ${trigger}`,
    `- Log ID: ${logId}`,
    `- Waktu selesai (UTC): ${finishedAt.toISOString()}`,
    `- Status: ${status.toUpperCase()}`,
    '',
    '## Ringkasan',
    summary,
    '',
    '## Detail Pemeriksaan',
    ...(checks.length ? checks.map(formatCheckLine) : ['- (tidak ada pemeriksaan)']),
  ].join('\n');
}

/**
 * Menjalankan satu tugas maintenance sekarang juga (manual atau scheduler).
 */
export async function runTask(taskId, { trigger = 'manual' } = {}) {
  const task = await getTaskById(taskId);
  const project = await getProjectById(task.project_id);
  const startedAt = Date.now();
  const startedDate = new Date();

  const logInsert = await query(
    `INSERT INTO maintenance_logs (task_id, project_id, status, check_type, summary, started_at)
     VALUES (?, ?, 'running', ?, ?, ?)`,
    [task.id, project.id, task.task_type, 'Pemeriksaan sedang berjalan...', startedDate],
  );
  const logId = logInsert.insertId;

  let checks = [];
  try {
    checks = await executeChecks(task, project, trigger);
  } catch (error) {
    checks = [{ name: 'execution_error', ok: false, error: error.message }];
  }

  const failedCount = checks.filter((check) => check.ok === false).length;
  const warningCount = checks.filter((check) => check.warning === true).length;
  let status = 'success';
  if (failedCount > 0) status = 'failed';
  else if (warningCount > 0) status = 'warning';

  let summary;
  if (status === 'failed') {
    summary = `${failedCount} dari ${checks.length} pemeriksaan gagal: ${failedCheckNames(checks)}.`;
  } else if (status === 'warning') {
    const names = checks.filter((check) => check.warning === true).map((check) => check.name).join(', ');
    summary = `${checks.length} pemeriksaan selesai dengan ${warningCount} peringatan: ${names}.`;
  } else {
    summary = `${checks.length} pemeriksaan lulus untuk proyek "${project.name}".`;
  }
  summary = truncate(summary, 500);

  const finishedAt = new Date();
  const durationMs = Date.now() - startedAt;
  const details = { trigger, checks, failed_count: failedCount, warning_count: warningCount };

  await query(
    `UPDATE maintenance_logs
     SET status = ?, summary = ?, details = ?, duration_ms = ?, finished_at = ?
     WHERE id = ?`,
    [status, summary, toJsonParam(details), durationMs, finishedAt, logId],
  );

  const nextRunAt = task.is_active && task.frequency !== 'manual' ? computeNextRun(task.frequency, finishedAt) : null;
  await query(
    `UPDATE maintenance_tasks
     SET last_run_at = ?, last_status = ?, next_run_at = ?
     WHERE id = ?`,
    [finishedAt, status, nextRunAt, task.id],
  );

  let report = null;
  try {
    report = await createReport({
      project_id: project.id,
      report_type: 'maintenance',
      title: `Laporan Maintenance: ${task.title} (${status})`,
      summary,
      content: buildMaintenanceReportContent({ task, project, logId, status, summary, checks, trigger, finishedAt }),
      status: 'final',
      metadata: {
        task_id: task.id,
        log_id: logId,
        maintenance_status: status,
        trigger,
        checks,
      },
    });
  } catch (reportError) {
    console.error(`[maintenance] Gagal membuat laporan untuk log #${logId}: ${reportError.message}`);
  }

  const taskConfig = task.config || {};
  if (taskConfig.notify_client === true) {
    try {
      await sendProjectUpdate(
        project.id,
        `Halo${project.client_name ? ` ${project.client_name}` : ''}, laporan maintenance proyek "${project.name}": ${summary}`,
      );
    } catch (notifyError) {
      console.error(`[maintenance] Gagal mengirim notifikasi client: ${notifyError.message}`);
    }
  }

  await logActivity({
    projectId: project.id,
    clientId: project.client_id,
    agent: 'maintenance',
    action: 'run_task',
    status: status === 'success' ? 'success' : status === 'warning' ? 'warning' : 'failed',
    input: { task_id: task.id, trigger },
    output: { log_id: logId, report_id: report?.id ?? null, status, checks },
    summary,
    durationMs,
  });

  const [log, updatedTask] = await Promise.all([getLogById(logId), getTaskById(task.id)]);
  return {
    status,
    summary,
    log,
    task: updatedTask,
    report,
    checks,
    duration_ms: durationMs,
  };
}
