import config from '../config/env.js';
import { query } from '../config/database.js';
import { truncate } from '../utils/helpers.js';
import { createProject, getProjectById } from './projectService.js';
import { getRequestById } from './projectRequestService.js';
import { logActivity } from './activityLogService.js';

// Proyek dengan status ini dianggap masih aktif/dikerjakan sehingga belum perlu membuat proyek baru.
const ACTIVE_PROJECT_STATUSES = ['planning', 'in_progress', 'testing', 'review'];

/**
 * Membuat proyek secara otomatis dari permintaan client kategori "new_project"
 * lalu memulai pembangunan website di background.
 *
 * Aturan:
 * - Hanya berjalan jika config.chat.autoBuildFromChat aktif.
 * - Jika client masih punya proyek aktif, permintaan baru ditautkan ke proyek tersebut
 *   (tidak membuat proyek ganda).
 * - Semua hasil (berhasil/gagal) dicatat di ai_activity_logs; fungsi ini tidak melempar error
 *   agar alur balasan ke client tetap berjalan.
 */
export async function autoCreateProjectFromRequest(requestOrId, { trigger = 'auto_chat' } = {}) {
  const requestId = Number(typeof requestOrId === 'object' && requestOrId !== null ? requestOrId.id : requestOrId);
  const fallbackClientId = typeof requestOrId === 'object' && requestOrId !== null ? requestOrId.client_id ?? null : null;
  const fallbackConversationId =
    typeof requestOrId === 'object' && requestOrId !== null ? requestOrId.conversation_id ?? null : null;

  let request = null;
  try {
    if (!Number.isSafeInteger(requestId) || requestId <= 0) {
      return { attempted: false, created: false, build_started: false, reason: 'invalid_request' };
    }
    request = await getRequestById(requestId);

    if (!config.chat.autoBuildFromChat) {
      return { attempted: false, created: false, build_started: false, reason: 'disabled', request };
    }
    if (request.category !== 'new_project') {
      return { attempted: false, created: false, build_started: false, reason: 'not_new_project', request };
    }
    if (request.project_id) {
      const existingProject = await getProjectById(request.project_id).catch(() => null);
      return {
        attempted: false,
        created: false,
        build_started: false,
        reason: 'already_linked',
        project: existingProject,
        request,
      };
    }

    // Satu proyek aktif per client: tautkan permintaan baru ke proyek yang sedang dikerjakan.
    const placeholders = ACTIVE_PROJECT_STATUSES.map(() => '?').join(', ');
    const activeRows = await query(
      `SELECT id FROM projects WHERE client_id = ? AND status IN (${placeholders}) ORDER BY id DESC LIMIT 1`,
      [request.client_id, ...ACTIVE_PROJECT_STATUSES],
    );
    if (activeRows.length) {
      const active = await getProjectById(activeRows[0].id);
      await query(
        "UPDATE project_requests SET project_id = ?, status = CASE WHEN status IN ('new', 'reviewed') THEN 'approved' ELSE status END WHERE id = ?",
        [active.id, request.id],
      );
      await logActivity({
        projectId: active.id,
        clientId: request.client_id,
        conversationId: request.conversation_id,
        agent: 'orchestrator',
        action: 'auto_link_request',
        status: 'info',
        input: { request_id: request.id, trigger },
        output: { project_id: active.id, reason: 'active_project_exists' },
        summary: truncate(`Permintaan #${request.id} ditautkan ke proyek aktif #${active.id} ("${active.name}").`, 300),
      });
      return {
        attempted: true,
        created: false,
        linked_existing: true,
        build_started: false,
        project: active,
        request: await getRequestById(request.id),
      };
    }

    const project = await createProject({
      client_id: request.client_id,
      request_id: request.id,
      priority: request.priority,
    });

    let buildStarted = false;
    let buildError = null;
    try {
      // Dynamic import untuk menghindari ketergantungan melingkar dengan developerAgent.
      const { startProjectBuild } = await import('../agents/developerAgent.js');
      startProjectBuild(project.id, { trigger: `auto_chat:${trigger}` }).catch((error) => {
        console.error(`[auto-project] Build proyek #${project.id} gagal: ${error.message}`);
      });
      buildStarted = true;
    } catch (error) {
      buildError = error.message;
      console.error(`[auto-project] Gagal memulai build proyek #${project.id}: ${error.message}`);
    }

    await logActivity({
      projectId: project.id,
      clientId: request.client_id,
      conversationId: request.conversation_id,
      agent: 'orchestrator',
      action: 'auto_create_project',
      status: buildStarted ? 'success' : 'failed',
      input: { request_id: request.id, trigger, title: request.title },
      output: { project_id: project.id, slug: project.slug, build_started: buildStarted, error: buildError },
      summary: buildStarted
        ? `Proyek "${project.name}" otomatis dibuat dari permintaan #${request.id} dan pembangunan dimulai di background.`
        : truncate(`Proyek "${project.name}" dibuat, tetapi build gagal dimulai: ${buildError}`, 300),
    });

    return {
      attempted: true,
      created: true,
      build_started: buildStarted,
      project: await getProjectById(project.id),
      request: await getRequestById(request.id),
      error: buildError,
    };
  } catch (error) {
    console.error(`[auto-project] Gagal membuat proyek otomatis: ${error.message}`);
    await logActivity({
      clientId: request?.client_id ?? fallbackClientId,
      conversationId: request?.conversation_id ?? fallbackConversationId,
      agent: 'orchestrator',
      action: 'auto_create_project',
      status: 'failed',
      input: { request_id: Number.isSafeInteger(requestId) ? requestId : null, trigger },
      output: { error: error.message },
      summary: truncate(`Gagal membuat proyek otomatis: ${error.message}`, 300),
    }).catch(() => {});
    return { attempted: true, created: false, build_started: false, error: error.message, request };
  }
}
