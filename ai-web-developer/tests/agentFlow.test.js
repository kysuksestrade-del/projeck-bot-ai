process.env.NODE_ENV = 'test';
// Paksa mode lokal (tanpa OpenAI), WhatsApp dry-run, dan GitHub nonaktif agar alur dapat diuji tanpa kredensial.
process.env.OPENAI_API_KEY = '';
process.env.AI_DEMO_MODE = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.GITHUB_TOKEN = '';
// Test ini menguji alur manual "Jadikan Proyek"; auto-build dari chat diuji di autoBuildFlow.test.js.
process.env.AUTO_BUILD_FROM_CHAT = 'false';

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createCleanupTracker, pollUntil, uniqueDigits } from './support/helpers.js';

let app;
let closeDatabase;
let query;
let config;
let schedulerService;
let tracker;
let auth;

const phone = uniqueDigits('0895', 8);
const startedAt = new Date();
let clientId;
let projectRequestId;
let bugRequestId;
let projectId;
let slug;
let lastReportCount = 0;

async function getProjectDetail() {
  const res = await auth(request(app).get(`/api/projects/${projectId}`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
}

async function waitForProjectIdle(label) {
  return pollUntil(async () => {
    const project = await getProjectDetail();
    if (project.is_busy) return null;
    return ['completed', 'on_hold', 'cancelled'].includes(project.status) ? project : null;
  }, { timeoutMs: 60000, intervalMs: 400, label });
}

before(async () => {
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase, query } = await import('../src/config/database.js'));
  ({ default: config } = await import('../src/config/env.js'));
  schedulerService = await import('../src/services/schedulerService.js');
  tracker = createCleanupTracker();
  auth = (req) => req.set('x-admin-key', config.adminApiKey);
});

after(async () => {
  try {
    if (tracker) await tracker.cleanup({ query, projectsDir: config.projectsDir });
  } finally {
    await closeDatabase();
  }
});

describe('Alur agen lokal end-to-end', () => {
  test('1. Simulator WhatsApp: permintaan proyek baru tercatat sebagai request + balasan agen', async () => {
    const res = await auth(request(app).post('/api/simulator/whatsapp')).send({
      phone,
      name: 'Bu Uji',
      message: 'Halo, saya ingin membuat website company profile untuk toko kue saya.',
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    const data = res.body.data;
    clientId = data.client.id;
    tracker.trackClient(clientId);

    assert.equal(data.mode, 'local');
    assert.equal(data.client.wa_phone, phone.replace(/^0/, '62'));
    assert.equal(data.delivery.dryRun, true);
    assert.equal(data.delivery.sent, false);
    assert.ok(data.reply.length > 20);
    assert.ok(data.conversation_id);

    assert.ok(data.request, 'Permintaan proyek harus dibuat dari pesan client');
    projectRequestId = data.request.id;
    assert.equal(data.request.category, 'new_project');
    assert.equal(data.request.source, 'whatsapp');
    assert.equal(data.request.status, 'new');
  });

  test('2. Sapaan tidak membuat request; laporan bug tercatat dengan kategori bug', async () => {
    const greeting = await auth(request(app).post('/api/simulator/whatsapp')).send({ phone, message: 'Halo' });
    assert.equal(greeting.status, 201);
    assert.equal(greeting.body.data.request, null);
    assert.ok(greeting.body.data.reply.length > 5);

    const bug = await auth(request(app).post('/api/simulator/whatsapp')).send({
      phone,
      message: 'Website kami error, halaman kontak tidak bisa dibuka dan muncul pesan error.',
    });
    assert.equal(bug.status, 201);
    bugRequestId = bug.body.data.request.id;
    assert.equal(bug.body.data.request.category, 'bug');

    const list = await auth(request(app).get(`/api/project-requests?client_id=${clientId}`));
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 2);
  });

  test('3. Request client dijadikan proyek (auto_build=false)', async () => {
    const res = await auth(request(app).post(`/api/project-requests/${projectRequestId}/create-project`)).send({
      auto_build: false,
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    projectId = res.body.data.project.id;
    slug = res.body.data.project.slug;
    tracker.trackProject(projectId);

    assert.equal(res.body.data.build_started, false);
    assert.equal(res.body.data.project.status, 'planning');
    assert.equal(res.body.data.project.deployment_status, 'not_ready');
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(Number(res.body.data.request.project_id), Number(projectId));
    assert.equal(res.body.data.request.status, 'approved');

    // Request yang sama tidak bisa dijadikan proyek dua kali.
    const duplicate = await auth(request(app).post(`/api/project-requests/${projectRequestId}/create-project`)).send({});
    assert.equal(duplicate.status, 400);
  });

  test('4. Build proyek di background: file dibuat, testing lulus, laporan final, deployment siap', async () => {
    const start = await auth(request(app).post(`/api/projects/${projectId}/build`)).send({});
    assert.equal(start.status, 202, JSON.stringify(start.body));
    assert.equal(start.body.data.started, true);
    assert.equal(start.body.data.mode, 'local');

    const project = await waitForProjectIdle('build proyek selesai');
    assert.equal(project.status, 'completed', JSON.stringify(project.reports?.map((report) => report.summary)));
    assert.equal(project.deployment_status, 'ready');
    assert.equal(project.is_busy, false);

    const filePaths = project.files.map((file) => file.file_path);
    for (const required of [
      'public/index.html',
      'public/styles.css',
      'public/app.js',
      'backend/server.js',
      'database/schema.sql',
      'tests/project.test.js',
      'package.json',
      'README.md',
      '.dockerignore',
      'Dockerfile',
      'deploy/DEPLOYMENT.md',
    ]) {
      assert.ok(filePaths.includes(required), `File ${required} seharusnya tercatat; ada: ${filePaths.join(', ')}`);
    }
    for (const file of project.files) {
      assert.ok(['created', 'updated'].includes(file.last_action));
      assert.ok(Number(file.size_bytes) > 0, `${file.file_path} seharusnya punya ukuran > 0`);
    }

    // File benar-benar ada di folder projects/<slug> dan dapat diuji langsung.
    const projectDir = path.join(config.projectsDir, slug);
    await fs.access(path.join(projectDir, 'public', 'index.html'));
    await fs.access(path.join(projectDir, 'backend', 'server.js'));
    await fs.access(path.join(projectDir, 'Dockerfile'));

    const projectReport = project.reports.find((report) => report.report_type === 'project');
    assert.ok(projectReport, 'Laporan proyek harus dibuat');
    assert.equal(projectReport.status, 'final');
    assert.match(projectReport.title, /^Laporan Proyek:/);
    assert.match(projectReport.content, /Status: LULUS/);
    assert.match(projectReport.content, /## Hasil Pengujian Otomatis/);
    assert.match(projectReport.content, /Generator lokal \(OpenAI belum dikonfigurasi\)/);
    assert.match(projectReport.content, /## Rencana & Skill Lokal/);
    assert.match(projectReport.content, /## Quality Gate Lokal/);
    assert.match(projectReport.content, /Quality gate lokal|Quality Gate Lokal/);
    assert.equal(projectReport.metadata?.app_type, 'company_profile');
    assert.equal(projectReport.metadata?.quality_gate?.passed, true);
    assert.ok(Number(projectReport.metadata?.tests?.tests) > 0);
    assert.equal(projectReport.metadata?.tests?.passed, true);

    const toolActivities = project.recent_activities.filter((activity) => activity.action === 'tool_call');
    assert.ok(toolActivities.length >= 8, `Tool call seharusnya tercatat banyak, ditemukan ${toolActivities.length}`);
    const testActivity = toolActivities.find((activity) => activity.tool_name === 'run_project_tests');
    assert.ok(testActivity, 'Aktivitas run_project_tests harus tercatat');
    assert.equal(testActivity.agent, 'developer_agent');
    assert.equal(testActivity.status, 'success');

    const buildActivity = project.recent_activities.find((activity) => activity.action === 'build_project' && activity.status === 'success');
    assert.ok(buildActivity, 'Aktivitas build_project sukses harus tercatat');

    lastReportCount = project.reports.length;
  });

  test('5. Pratinjau publik menyajikan website dan formulir kontak mencatat request website', async () => {
    const page = await request(app).get(`/preview/${slug}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.text, /id="contact-form"/);

    const css = await request(app).get(`/preview/${slug}/styles.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers['content-type'], /text\/css/);

    const script = await request(app).get(`/preview/${slug}/app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers['content-type'], /javascript/);

    const redirect = await request(app).get(`/preview/${slug}`);
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.location, `/preview/${slug}/`);

    const contact = await request(app).post(`/api/preview/${slug}/contact`).send({
      name: 'Tamu Website',
      email: 'tamu@example.com',
      message: 'Saya tertarik dengan layanan pembuatan website Anda.',
    });
    assert.equal(contact.status, 201, JSON.stringify(contact.body));
    const contactRequestId = contact.body.data.request_id;

    const requestDetail = await auth(request(app).get(`/api/project-requests/${contactRequestId}`));
    assert.equal(requestDetail.status, 200);
    assert.equal(requestDetail.body.data.source, 'website');
    assert.equal(requestDetail.body.data.category, 'question');
    assert.equal(Number(requestDetail.body.data.project_id), Number(projectId));
    assert.match(requestDetail.body.data.request_text, /tamu@example\.com/);

    const invalid = await request(app).post(`/api/preview/${slug}/contact`).send({ name: 'A', email: 'bukan-email', message: 'pendek' });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.success, false);
  });

  test('6. Alur deployment production: siapkan -> ajukan -> setujui admin -> tandai live', async () => {
    const prepare = await auth(request(app).post(`/api/projects/${projectId}/deployment/prepare`)).send({});
    assert.equal(prepare.status, 200, JSON.stringify(prepare.body));
    assert.equal(prepare.body.data.deployment_status, 'ready');
    assert.deepEqual([...prepare.body.data.files].sort(), ['.dockerignore', 'Dockerfile', 'deploy/DEPLOYMENT.md'].sort());

    const requestApproval = await auth(request(app).post(`/api/projects/${projectId}/deployment/request-approval`)).send({ requested_by: 'admin-uji' });
    assert.equal(requestApproval.status, 201, JSON.stringify(requestApproval.body));
    assert.equal(requestApproval.body.data.project.deployment_status, 'awaiting_approval');
    assert.equal(requestApproval.body.data.report.status, 'draft');

    // Belum boleh ditandai live sebelum disetujui.
    const tooEarly = await auth(request(app).post(`/api/projects/${projectId}/deployment/complete`)).send({ live_url: 'https://contoh.example.com' });
    assert.equal(tooEarly.status, 409);

    const approve = await auth(request(app).post(`/api/projects/${projectId}/deployment/approve`)).send({ approved_by: 'admin-uji' });
    assert.equal(approve.status, 200, JSON.stringify(approve.body));
    assert.equal(approve.body.data.project.deployment_status, 'approved');
    assert.equal(approve.body.data.project.deployment_approved_by, 'admin-uji');
    assert.equal(approve.body.data.report.status, 'final');

    const invalidUrl = await auth(request(app).post(`/api/projects/${projectId}/deployment/complete`)).send({ live_url: 'bukan-url' });
    assert.equal(invalidUrl.status, 400);

    const live = await auth(request(app).post(`/api/projects/${projectId}/deployment/complete`)).send({
      live_url: 'https://contoh.example.com',
      recorded_by: 'admin-uji',
    });
    assert.equal(live.status, 200, JSON.stringify(live.body));
    assert.equal(live.body.data.project.deployment_status, 'deployed');
    assert.equal(live.body.data.project.live_url, 'https://contoh.example.com/');

    const detail = await getProjectDetail();
    const deploymentReports = detail.reports.filter((report) => report.report_type === 'deployment');
    assert.equal(deploymentReports.length, 3);
    assert.ok(deploymentReports.some((report) => report.title.startsWith('Permintaan Persetujuan Deployment')));
    assert.ok(deploymentReports.some((report) => report.title.startsWith('Deployment Disetujui')));
    assert.ok(deploymentReports.some((report) => report.title.startsWith('Website Live') && report.status === 'final'));
    lastReportCount = detail.reports.length;
  });

  test('7. Publish GitHub tanpa token ditolak dengan pesan jelas', async () => {
    const res = await auth(request(app).post(`/api/projects/${projectId}/github/push`)).send({ repo_name: 'proyek-uji' });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.match(res.body.error.message, /GITHUB_TOKEN/);
  });

  test('8. Problem solving mode lokal jujur: laporan draft "Belum Diperbaiki", bug tidak ditandai selesai', async () => {
    const link = await auth(request(app).put(`/api/project-requests/${bugRequestId}`)).send({ project_id: projectId });
    assert.equal(link.status, 200, JSON.stringify(link.body));

    const start = await auth(request(app).post(`/api/projects/${projectId}/fix`)).send({
      issue: 'Halaman kontak tidak bisa dibuka dan muncul pesan error.',
      request_id: bugRequestId,
      notify: false,
    });
    assert.equal(start.status, 202, JSON.stringify(start.body));
    assert.equal(start.body.data.mode, 'local');

    const project = await waitForProjectIdle('perbaikan mode lokal selesai');
    assert.equal(project.status, 'completed', 'Mode lokal tidak boleh mengubah status proyek seolah sudah diperbaiki');
    assert.equal(project.reports.length, lastReportCount + 1);

    const fixReport = project.reports.find((report) => report.report_type === 'bug_fix');
    assert.ok(fixReport, 'Laporan bug_fix harus dibuat');
    assert.equal(fixReport.status, 'draft');
    assert.match(fixReport.title, /^Belum Diperbaiki Otomatis:/);
    assert.match(fixReport.summary, /masalah belum diperbaiki|tidak dapat dijalankan/i);
    assert.equal(fixReport.metadata?.mode, 'local');

    const bugRequest = await auth(request(app).get(`/api/project-requests/${bugRequestId}`));
    assert.notEqual(bugRequest.body.data.status, 'completed');

    const fixActivity = project.recent_activities.find((activity) => activity.action === 'solve_problem' && activity.status === 'warning');
    assert.ok(fixActivity, 'Aktivitas solve_problem warning harus tercatat');

    // Mode lokal tidak boleh membuat file berubah.
    const stillHasPage = await fs.readFile(path.join(config.projectsDir, slug, 'public', 'index.html'), 'utf8');
    assert.match(stillHasPage, /id="contact-form"/);
  });

  test('9. Maintenance: database_check dan backup berjalan, laporan final dibuat', async () => {
    const createDbTask = await auth(request(app).post('/api/maintenance/tasks')).send({
      project_id: projectId,
      title: 'Cek database harian (uji)',
      task_type: 'database_check',
      frequency: 'daily',
      config: {},
    });
    assert.equal(createDbTask.status, 201, JSON.stringify(createDbTask.body));
    const dbTaskId = createDbTask.body.data.id;
    assert.equal(createDbTask.body.data.is_active, true);
    assert.ok(createDbTask.body.data.next_run_at, 'Tugas harian aktif harus punya jadwal berikutnya');

    // Daftar tugas untuk halaman Maintenance dashboard (termasuk jumlah log) harus bisa dimuat.
    const listTasks = await auth(request(app).get('/api/maintenance/tasks?page=1&limit=10'));
    assert.equal(listTasks.status, 200, JSON.stringify(listTasks.body));
    const listedTask = listTasks.body.data.find((task) => task.id === dbTaskId);
    assert.ok(listedTask, 'Tugas maintenance yang baru dibuat harus muncul di daftar');
    assert.equal(Number(listedTask.total_logs), 0);

    const runDb = await auth(request(app).post(`/api/maintenance/tasks/${dbTaskId}/run`)).send({});
    assert.equal(runDb.status, 200, JSON.stringify(runDb.body));
    assert.equal(runDb.body.data.status, 'success');
    assert.equal(runDb.body.data.checks[0].name, 'database_check');
    assert.equal(runDb.body.data.checks[0].ok, true);
    assert.ok(Number(runDb.body.data.checks[0].tables) >= 10);

    const createBackupTask = await auth(request(app).post('/api/maintenance/tasks')).send({
      project_id: projectId,
      title: 'Backup database manual (uji)',
      task_type: 'backup',
      frequency: 'manual',
      config: {},
    });
    assert.equal(createBackupTask.status, 201, JSON.stringify(createBackupTask.body));
    const backupTaskId = createBackupTask.body.data.id;
    assert.equal(createBackupTask.body.data.next_run_at, null);

    const runBackup = await auth(request(app).post(`/api/maintenance/tasks/${backupTaskId}/run`)).send({});
    assert.equal(runBackup.status, 200, JSON.stringify(runBackup.body));
    assert.equal(runBackup.body.data.status, 'success');
    const backupCheck = runBackup.body.data.checks[0];
    assert.equal(backupCheck.name, 'backup');
    assert.equal(backupCheck.ok, true);
    assert.ok(['mysqldump', 'javascript'].includes(backupCheck.method));
    assert.ok(Number(backupCheck.size_bytes) > 0);

    const backupFile = path.join(config.rootDir, backupCheck.relative_path);
    tracker.trackFile(backupFile);
    const backupStat = await fs.stat(backupFile);
    assert.equal(backupStat.size, Number(backupCheck.size_bytes));

    const logs = await auth(request(app).get(`/api/maintenance/logs?project_id=${projectId}`));
    assert.equal(logs.status, 200);
    assert.ok(logs.body.data.length >= 2);
    const logDetail = await auth(request(app).get(`/api/maintenance/logs/${runBackup.body.data.log.id}`));
    assert.equal(logDetail.status, 200);
    assert.equal(logDetail.body.data.details.trigger, 'manual');
    assert.equal(logDetail.body.data.status, 'success');

    const detail = await getProjectDetail();
    const maintenanceReports = detail.reports.filter((report) => report.report_type === 'maintenance');
    assert.ok(maintenanceReports.length >= 2);
    assert.ok(maintenanceReports.every((report) => report.status === 'final'));
    lastReportCount = detail.reports.length;
  });

  test('10. Scheduler menjalankan tugas yang jatuh tempo dan menghitung jadwal berikutnya', async () => {
    // Buat tugas bulanan lalu majukan next_run_at ke masa lalu agar dianggap jatuh tempo.
    const createRes = await auth(request(app).post('/api/maintenance/tasks')).send({
      project_id: projectId,
      title: 'Cek database terjadwal (uji scheduler)',
      task_type: 'database_check',
      frequency: 'monthly',
      config: {},
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
    const taskId = createRes.body.data.id;

    await query('UPDATE maintenance_tasks SET next_run_at = ? WHERE id = ?', [new Date(startedAt.getTime() - 60000), taskId]);

    const due = await auth(request(app).get('/api/maintenance/upcoming'));
    assert.equal(due.status, 200);
    assert.ok(due.body.data.some((task) => task.id === taskId), 'Tugas jatuh tempo harus muncul di daftar upcoming');

    const result = await schedulerService.runDueMaintenanceTasks();
    assert.equal(result.skipped, false);
    const executed = result.results.find((item) => item.task_id === taskId);
    assert.ok(executed, 'Scheduler harus menjalankan tugas yang jatuh tempo');
    assert.equal(executed.status, 'success');
    assert.ok(executed.log_id);

    const taskRes = await auth(request(app).get(`/api/maintenance/tasks/${taskId}`));
    assert.equal(taskRes.status, 200);
    assert.equal(taskRes.body.data.last_status, 'success');
    assert.ok(taskRes.body.data.last_run_at);
    assert.ok(new Date(taskRes.body.data.next_run_at).getTime() > Date.now(), 'next_run_at harus dijadwalkan ulang ke masa depan');

    const logsForTask = await query('SELECT COUNT(*) AS total FROM maintenance_logs WHERE task_id = ?', [taskId]);
    assert.equal(Number(logsForTask[0].total), 1);

    const schedulerStatus = schedulerService.getSchedulerStatus();
    assert.equal(schedulerStatus.running, false, 'Scheduler tidak boleh berjalan otomatis saat test');
  });

  test('11. Dashboard overview, laporan, file, dan aktivitas AI mencerminkan data nyata', async () => {
    const overview = await auth(request(app).get('/api/dashboard/overview'));
    assert.equal(overview.status, 200);
    const { stats, system } = overview.body.data;
    assert.ok(stats.total_clients >= 1);
    assert.ok(stats.total_projects >= 1);
    assert.ok(stats.completed_projects >= 1);
    assert.equal(system.ai_mode, 'local');
    assert.equal(system.whatsapp_dry_run, true);
    assert.equal(system.github_enabled, false);

    const reports = await auth(request(app).get(`/api/reports?project_id=${projectId}`));
    assert.equal(reports.status, 200);

    const detail = await getProjectDetail();
    const reportId = detail.reports[0].id;
    const reportDetail = await auth(request(app).get(`/api/reports/${reportId}`));
    assert.equal(reportDetail.status, 200);
    assert.ok(reportDetail.body.data.content.length > 50);

    const activities = await auth(request(app).get(`/api/ai-activities?project_id=${projectId}&limit=5`));
    assert.equal(activities.status, 200);
    assert.ok(activities.body.data.length > 0);
    const activityDetail = await auth(request(app).get(`/api/ai-activities/${activities.body.data[0].id}`));
    assert.equal(activityDetail.status, 200);

    const files = await auth(request(app).get(`/api/project-files?project_id=${projectId}&limit=5`));
    assert.equal(files.status, 200);
    assert.ok(files.body.data.length > 0);
  });

  test('12. Pembatalan proyek bersifat soft (status cancelled) dan menolak pesan kontak baru', async () => {
    const cancel = await auth(request(app).delete(`/api/projects/${projectId}`));
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.data.status, 'cancelled');

    const other = await auth(request(app).post('/api/projects')).send({ client_id: clientId, name: 'Proyek Lain (uji)', auto_build: false });
    assert.equal(other.status, 201, JSON.stringify(other.body));
    tracker.trackProject(other.body.data.id);

    const contact = await request(app).post(`/api/preview/${slug}/contact`).send({
      name: 'Tamu Website',
      email: 'tamu@example.com',
      message: 'Pesan setelah proyek dibatalkan.',
    });
    assert.equal(contact.status, 400);

    const saveProject = await auth(request(app).post('/api/projects')).send({
      client_id: clientId,
      name: 'Proyek Auto Build (uji)',
      description: 'Uji auto build saat pembuatan proyek.',
      auto_build: true,
    });
    assert.equal(saveProject.status, 201, JSON.stringify(saveProject.body));
    assert.equal(saveProject.body.data.build_started, true);
    const autoProjectId = saveProject.body.data.id;
    tracker.trackProject(autoProjectId);

    const autoDone = await pollUntil(async () => {
      const res = await auth(request(app).get(`/api/projects/${autoProjectId}`));
      const project = res.body.data;
      if (project.is_busy) return null;
      return ['completed', 'on_hold'].includes(project.status) ? project : null;
    }, { timeoutMs: 60000, intervalMs: 400, label: 'auto build proyek selesai' });
    assert.equal(autoDone.status, 'completed', JSON.stringify(autoDone.reports?.map((report) => report.summary)));
  });
});
