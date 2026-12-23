import { badRequest } from '../utils/errors.js';
import { parseId } from '../utils/helpers.js';
import {
  createRequest,
  deleteRequest,
  getRequestById,
  listRequests,
  updateRequest,
} from '../services/projectRequestService.js';
import { createProject } from '../services/projectService.js';
import { isProjectBusy, startProjectBuild } from '../agents/developerAgent.js';
import { isAiEnabled } from '../services/openaiService.js';

export async function list(req, res) {
  const result = await listRequests(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function create(req, res) {
  const request = await createRequest({ ...req.body, source: req.body?.source || 'dashboard' });
  res.status(201).json({ success: true, message: 'Permintaan berhasil dicatat.', data: request });
}

export async function detail(req, res) {
  const request = await getRequestById(parseId(req.params.id, 'ID permintaan'));
  res.json({ success: true, data: request });
}

export async function update(req, res) {
  const request = await updateRequest(parseId(req.params.id, 'ID permintaan'), req.body);
  res.json({ success: true, message: 'Permintaan berhasil diperbarui.', data: request });
}

export async function remove(req, res) {
  await deleteRequest(parseId(req.params.id, 'ID permintaan'));
  res.json({ success: true, message: 'Permintaan berhasil dihapus.' });
}

export async function createProjectFromRequest(req, res) {
  const requestId = parseId(req.params.id, 'ID permintaan');
  const request = await getRequestById(requestId);
  if (['rejected', 'completed'].includes(request.status)) {
    throw badRequest(`Permintaan berstatus "${request.status}" tidak dapat dijadikan proyek baru.`);
  }
  if (request.project_id) {
    throw badRequest(`Permintaan ini sudah terhubung ke proyek #${request.project_id}.`);
  }

  const autoBuild = req.body?.auto_build === true;
  const project = await createProject({
    client_id: request.client_id,
    request_id: request.id,
    name: req.body?.name,
    description: req.body?.description,
    requirements: req.body?.requirements,
    priority: req.body?.priority || request.priority,
    deadline: req.body?.deadline,
  });

  let buildStarted = false;
  if (autoBuild) {
    if (isProjectBusy(project.id)) throw new Error('Proyek sedang diproses.');
    startProjectBuild(project.id, { trigger: 'request_approval' }).catch((error) => {
      console.error(`[project-request] Build proyek #${project.id} gagal: ${error.message}`);
    });
    buildStarted = true;
  }

  res.status(201).json({
    success: true,
    message: buildStarted
      ? 'Proyek dibuat dan pembangunan dimulai di background.'
      : 'Proyek berhasil dibuat dari permintaan client.',
    data: {
      project,
      request: await getRequestById(requestId),
      build_started: buildStarted,
      mode: isAiEnabled() ? 'openai' : 'local',
    },
  });
}
