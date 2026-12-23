import { badRequest, conflict } from '../utils/errors.js';
import { parseId } from '../utils/helpers.js';
import {
  cancelProject,
  createProject,
  getProjectById,
  getProjectDetail,
  listProjects,
  updateProject,
} from '../services/projectService.js';
import { getRequestById } from '../services/projectRequestService.js';
import {
  approveDeployment,
  markDeploymentLive,
  prepareDeploymentFiles,
  requestDeploymentApproval,
} from '../services/deploymentService.js';
import { pushProjectToGitHub } from '../services/githubService.js';
import { isAiEnabled } from '../services/openaiService.js';
import {
  isProjectBusy,
  startProjectBuild,
  startProjectFix,
} from '../agents/developerAgent.js';
import { createProjectToolExecutor } from '../tools/projectTools.js';
import {
  ensureProjectStarterFiles,
  getProjectFileContent,
  listProjectWorkspaceFiles,
  saveProjectFileByAdmin,
} from '../services/projectWorkspaceService.js';

export async function list(req, res) {
  const result = await listProjects(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function create(req, res) {
  const autoBuild = req.body?.auto_build === true;
  const project = await createProject(req.body);

  let buildStarted = false;
  if (autoBuild) {
    startProjectBuild(project.id, {
      instructions: typeof req.body?.instructions === 'string' ? req.body.instructions.slice(0, 4000) : '',
      trigger: 'dashboard',
    }).catch((error) => {
      console.error(`[projects] Build proyek #${project.id} gagal: ${error.message}`);
    });
    buildStarted = true;
  }

  res.status(201).json({
    success: true,
    message: buildStarted
      ? 'Proyek berhasil dibuat dan pembangunan dimulai di background.'
      : 'Proyek berhasil dibuat.',
    data: { ...project, build_started: buildStarted, mode: isAiEnabled() ? 'openai' : 'local' },
  });
}

export async function detail(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const project = await getProjectDetail(id);
  res.json({ success: true, data: { ...project, is_busy: isProjectBusy(id) } });
}

export async function update(req, res) {
  const project = await updateProject(parseId(req.params.id, 'ID proyek'), req.body);
  res.json({ success: true, message: 'Proyek berhasil diperbarui.', data: project });
}

export async function remove(req, res) {
  const project = await cancelProject(parseId(req.params.id, 'ID proyek'));
  res.json({
    success: true,
    message: 'Proyek dibatalkan (status cancelled; data dan file tetap tersimpan, tidak dihapus permanen).',
    data: project,
  });
}

export async function build(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  await getProjectById(id);
  if (isProjectBusy(id)) throw conflict('Proyek sedang diproses (build/perbaikan). Tunggu hingga selesai.');

  const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.trim().slice(0, 4000) : '';
  startProjectBuild(id, { instructions, trigger: 'dashboard' }).catch((error) => {
    console.error(`[projects] Build proyek #${id} gagal: ${error.message}`);
  });

  res.status(202).json({
    success: true,
    message: 'Pembangunan proyek dimulai di background. Pantau status proyek dan aktivitas AI di dashboard.',
    data: { project_id: id, started: true, mode: isAiEnabled() ? 'openai' : 'local' },
  });
}

export async function fix(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  await getProjectById(id);
  if (isProjectBusy(id)) throw conflict('Proyek sedang diproses (build/perbaikan). Tunggu hingga selesai.');

  const issue = typeof req.body?.issue === 'string' ? req.body.issue.trim() : '';
  if (issue.length < 5) throw badRequest('issue wajib diisi (minimal 5 karakter).');
  if (issue.length > 8000) throw badRequest('issue maksimal 8000 karakter.');

  let requestId = null;
  if (req.body?.request_id !== undefined && req.body?.request_id !== null && req.body?.request_id !== '') {
    requestId = parseId(req.body.request_id, 'ID permintaan');
    const request = await getRequestById(requestId);
    if (Number(request.project_id) !== id) throw badRequest('Permintaan terkait tidak terhubung dengan proyek ini.');
  }

  const notify = req.body?.notify === undefined ? true : Boolean(req.body.notify);
  startProjectFix(id, { issue, requestId, trigger: 'dashboard', notify }).catch((error) => {
    console.error(`[projects] Perbaikan proyek #${id} gagal: ${error.message}`);
  });

  res.status(202).json({
    success: true,
    message: 'Analisis dan perbaikan masalah dimulai di background. Pantau laporan dan aktivitas AI.',
    data: { project_id: id, started: true, mode: isAiEnabled() ? 'openai' : 'local' },
  });
}

export async function prepareDeployment(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const project = await getProjectById(id);
  if (isProjectBusy(id)) throw conflict('Proyek sedang diproses. Tunggu hingga selesai sebelum menyiapkan deployment.');

  const executeTool = createProjectToolExecutor({ project, agent: 'deployment_admin' });
  const result = await prepareDeploymentFiles(project, {
    writeFile: (filePath, content) =>
      executeTool('write_project_file', {
        file_path: filePath,
        content,
        description: 'Disiapkan untuk deployment melalui dashboard.',
      }),
  });

  res.json({
    success: true,
    message: 'File deployment berhasil disiapkan. Deployment production tetap memerlukan pengajuan dan persetujuan admin.',
    data: { project: await getProjectById(id), ...result },
  });
}

export async function requestApproval(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const requestedBy = typeof req.body?.requested_by === 'string' && req.body.requested_by.trim() ? req.body.requested_by.trim().slice(0, 120) : 'admin';
  const result = await requestDeploymentApproval(id, { requestedBy });
  res.status(201).json({
    success: true,
    message: 'Permintaan persetujuan deployment dibuat. Belum ada deployment production yang dijalankan.',
    data: result,
  });
}

export async function approve(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  let approvedBy = 'admin';
  if (typeof req.body?.approved_by === 'string' && req.body.approved_by.trim()) {
    approvedBy = req.body.approved_by.trim().slice(0, 120);
  }
  const result = await approveDeployment(id, { approvedBy });
  res.json({ success: true, message: 'Deployment production disetujui.', data: result });
}

export async function markLive(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const approvedBy = typeof req.body?.recorded_by === 'string' && req.body.recorded_by.trim() ? req.body.recorded_by.trim().slice(0, 120) : 'admin';
  const result = await markDeploymentLive(id, { liveUrl: req.body?.live_url, approvedBy });
  res.json({ success: true, message: 'URL production dicatat dan proyek ditandai live.', data: result });
}

export async function listFiles(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const project = await getProjectById(id);
  const workspace = await listProjectWorkspaceFiles(project);
  res.json({ success: true, data: workspace });
}

export async function readFile(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const project = await getProjectById(id);
  const filePath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
  if (!filePath) throw badRequest('Query "path" wajib diisi (contoh: public/index.html).');
  const file = await getProjectFileContent(project, filePath);
  res.json({ success: true, data: { ...file, project_id: project.id, slug: project.slug } });
}

export async function saveFile(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const project = await getProjectById(id);
  if (isProjectBusy(id)) throw conflict('Proyek sedang diproses (build/perbaikan). Tunggu hingga selesai sebelum mengubah file.');
  const body = req.body || {};
  const result = await saveProjectFileByAdmin(project, {
    filePath: body.file_path ?? body.path,
    content: body.content,
    description: typeof body.description === 'string' ? body.description : null,
  });
  res.json({
    success: true,
    message: result.action === 'created'
      ? `File ${result.file_path} berhasil dibuat di folder proyek.`
      : `File ${result.file_path} berhasil diperbarui di folder proyek.`,
    data: result,
  });
}

export async function ensureFiles(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  const project = await getProjectById(id);
  const result = await ensureProjectStarterFiles(project, { actor: 'admin' });
  res.json({
    success: true,
    message: result.created.length
      ? `${result.created.length} file awal dibuat; ${result.existing.length} file sudah ada dan tidak ditimpa.`
      : 'Semua file awal sudah ada; tidak ada yang perlu dibuat.',
    data: result,
  });
}

export async function pushGitHub(req, res) {
  const id = parseId(req.params.id, 'ID proyek');
  if (isProjectBusy(id)) throw conflict('Proyek sedang diproses. Tunggu hingga selesai sebelum publikasi GitHub.');
  const result = await pushProjectToGitHub(id, {
    repo_name: req.body?.repo_name,
    private: req.body?.private,
    branch: req.body?.branch,
    message: req.body?.message,
  });
  res.json({
    success: true,
    message: `Proyek berhasil dipublikasikan ke ${result.repo_url}.`,
    data: result,
  });
}
