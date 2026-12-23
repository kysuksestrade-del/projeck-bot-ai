import { runToolLoop, isAiEnabled } from '../services/openaiService.js';
import { getClientProjects, getClientById, updateClient } from '../services/clientService.js';
import { createRequest } from '../services/projectRequestService.js';
import { autoCreateProjectFromRequest } from '../services/autoProjectService.js';
import { logActivity } from '../services/activityLogService.js';
import { AppError } from '../utils/errors.js';
import { truncate } from '../utils/helpers.js';
import { CLIENT_TOOLS, buildClientSupportPrompt } from './prompts.js';
import { composeLocalReply, detectCategory, polishReplyText } from './localReplyComposer.js';
import { getOperatingHoursStatus } from '../services/operatingHoursService.js';

function buildHistoryMessages(history = [], fallbackText = '') {
  const messages = history
    .filter((message) => message && typeof message.content === 'string' && message.content.trim())
    .slice(-20)
    .map((message) => ({
      role: message.direction === 'inbound' ? 'user' : 'assistant',
      content: message.sender_type === 'admin' ? `[Admin] ${message.content}` : message.content,
    }));

  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    messages.push({ role: 'user', content: fallbackText || 'Halo' });
  }
  return messages;
}

function summarizeAutoProject(autoProject) {
  if (!autoProject) return null;
  return {
    attempted: Boolean(autoProject.attempted),
    created: Boolean(autoProject.created),
    linked_existing: Boolean(autoProject.linked_existing),
    build_started: Boolean(autoProject.build_started),
    project_id: autoProject.project?.id ?? null,
    project_name: autoProject.project?.name ?? null,
    project_slug: autoProject.project?.slug ?? null,
    project_status: autoProject.project?.status ?? null,
    preview_path: autoProject.project?.slug ? `/preview/${autoProject.project.slug}/` : null,
    reason: autoProject.reason ?? null,
    error: autoProject.error ?? null,
  };
}

function createClientToolExecutor({ client, conversationId, toolState = null }) {
  return async function executeClientTool(name, args = {}) {
    const startedAt = Date.now();

    async function run() {
      if (name === 'create_project_request') {
        const projectId = args.project_id === undefined || args.project_id === null || args.project_id === '' ? null : Number(args.project_id);
        if (projectId !== null) {
          const owned = await getClientProjects(client.id);
          if (!owned.some((project) => Number(project.id) === projectId)) {
            return { error: `Proyek dengan ID ${projectId} bukan milik client ini. Gunakan list_client_projects untuk melihat ID yang benar.` };
          }
        }
        const request = await createRequest({
          client_id: client.id,
          conversation_id: conversationId,
          project_id: projectId,
          title: args.title,
          request_text: args.request_text,
          category: args.category,
          priority: args.priority || 'medium',
          source: 'whatsapp',
        });

        // Permintaan proyek baru otomatis dibuatkan proyek dan langsung dibangun di background.
        let autoProject = null;
        if (request.category === 'new_project') {
          autoProject = await autoCreateProjectFromRequest(request, { trigger: 'whatsapp_openai' });
          if (toolState) toolState.autoProject = autoProject;
        }
        const latestRequest = autoProject?.request ?? request;
        if (toolState) toolState.request = latestRequest;

        return {
          ok: true,
          request_id: latestRequest.id,
          title: latestRequest.title,
          category: latestRequest.category,
          status: latestRequest.status,
          project_id: latestRequest.project_id ?? null,
          auto_project: summarizeAutoProject(autoProject),
        };
      }

      if (name === 'update_client_profile') {
        const payload = {};
        for (const field of ['name', 'business_name', 'email', 'notes']) {
          if (args[field] !== undefined) payload[field] = args[field];
        }
        if (!Object.keys(payload).length) return { error: 'Tidak ada data profil yang dikirim.' };
        const updated = await updateClient(client.id, payload);
        return {
          ok: true,
          profile: {
            name: updated.name,
            business_name: updated.business_name,
            email: updated.email,
            notes: updated.notes,
          },
        };
      }

      if (name === 'list_client_projects') {
        const projects = await getClientProjects(client.id);
        return {
          projects: projects.map((project) => ({
            id: project.id,
            name: project.name,
            status: project.status,
            live_url: project.live_url,
            repo_url: project.repo_url,
          })),
        };
      }

      return { error: `Tool "${name}" tidak dikenal.` };
    }

    try {
      const result = await run();
      await logActivity({
        clientId: client.id,
        conversationId,
        agent: 'client_support',
        action: 'tool_call',
        toolName: name,
        status: result?.error ? 'failed' : 'success',
        input: args,
        output: result,
        summary: result?.error
          ? truncate(result.error, 300)
          : name === 'create_project_request'
            ? `Permintaan #${result.request_id} dicatat (${result.category}).`
            : `Tool ${name} selesai.`,
        durationMs: Date.now() - startedAt,
      });
      return result;
    } catch (error) {
      const message = error?.message || 'Tool gagal dijalankan.';
      await logActivity({
        clientId: client.id,
        conversationId,
        agent: 'client_support',
        action: 'tool_call',
        toolName: name,
        status: 'failed',
        input: args,
        output: { error: message },
        summary: truncate(message, 300),
        durationMs: Date.now() - startedAt,
      });
      return { error: message };
    }
  };
}

const GREETING_ONLY_PATTERN =
  /^(halo+|hai+|hi+|hello+|pagi+|siang+|sore+|malam+|assalamualaikum|assalamu'alaikum|permisi|tes+|test+|p+|punten|sampurasun)(\s+(kak|ka|min|admin|semua|gan|sis|bang|mas|mbak|pak|bu))?[\s,!.]*$/i;

const THANKS_ONLY_PATTERN =
  /^(terima kasih|makasih|trims|thanks|thank you|oke+|ok+|okay|sip+|siap|mantap|baik|baiklah|noted|diterima|sudah|sudah cukup|cukup)((\s+(banyak|ya|yah|kak|ka|min|admin|atas\s+infonya|semua))+)?[\s,!.]*$/i;

const REQUEST_HINTS = ['buat', 'bikin', 'website', 'web', 'fitur', 'bug', 'error', 'rusak', 'maintenance', 'harga', 'biaya', 'revisi', 'tambah', 'aplikasi', 'toko', 'konsultasi', 'tolong', 'bantu', 'mau', 'ingin', 'butuh'];

const SMALLTALK_PATTERNS = [
  {
    kind: 'kabar',
    pattern:
      /^(apa\s+kabar|kabarnya|bagaimana\s+kabar|gimana\s+kabar|kamu\s+apa\s+kabar|anda\s+apa\s+kabar)(\s+(kak|ka|min|admin|dong|ya))?[\s?!.,]*$/i,
  },
  {
    kind: 'identity',
    pattern: /^(kamu|anda|ini)\s+(siapa|bot|robot|manusia|ai)(\s+(sih|ya|kak|dong))?[\s?!.,]*$/i,
  },
  {
    kind: 'identity',
    pattern: /^(ini\s+)?(bot|robot|ai|asisten\s+otomatis)(\s+(ya|kah|apa))?[\s?!.,]*$/i,
  },
];

function detectSmallTalk(clean) {
  if (clean.length > 80) return null;
  if (REQUEST_HINTS.some((word) => clean.toLowerCase().includes(word))) return null;
  for (const { kind, pattern } of SMALLTALK_PATTERNS) {
    if (pattern.test(clean)) return kind;
  }
  return null;
}

function extractRecentReplies(history = [], limit = 6) {
  return history
    .filter(
      (message) =>
        message &&
        message.direction === 'outbound' &&
        typeof message.content === 'string' &&
        message.content.trim(),
    )
    .slice(-limit)
    .map((message) => message.content.trim());
}

/**
 * Membersihkan pesan client menjadi judul/nama proyek yang ringkas.
 * Contoh: "Halo, saya ingin membuat website company profile untuk toko kue saya."
 *       -> "Website company profile untuk toko kue"
 */
export function makeLocalTitle(text) {
  const original = String(text ?? '').replace(/\s+/g, ' ').trim();
  let clean = original
    .replace(/^(assalamualaikum|assalamu'alaikum|selamat\s+(pagi|siang|sore|malam)|halo+|hai+|hi+|hello+|pagi+|siang+|sore+|malam+|permisi)[\s,!.]+/i, '')
    .replace(/^(kak|ka|min|admin|gan|sis|bang|mas|mbak|pak|bu)[\s,]+/i, '')
    .replace(
      /^(saya|aku|kami|gw|gue|kita)\s+(ingin|mau|pengen|pingin|butuh|membutuhkan|berencana|minta)\s+(membuat|membuatkan|buat|buatkan|bikin|bikinkan|dibuatkan|dibikinkan|punya|memiliki)?\s*/i,
      '',
    )
    .replace(/^(tolong|mohon|bisa|bisakah|minta|bantu)\s+(saya\s+|kami\s+)?(buat|buatkan|bikin|bikinkan|membuat|membuatkan)?\s*/i, '')
    .replace(/^(buatkan|bikinkan|buat|bikin|membuat|membuatkan|membangun|rancang|rancangkan|desain|desainkan)\s+(saya\s+|kami\s+)?/i, '');

  clean = clean
    .replace(/[\s.!?,]+$/g, '')
    .replace(/\s+(saya|kami|aku)$/i, '')
    .replace(/[\s,]+(ya|yah|dong|kak|ka|min|admin|terima kasih|makasih|thanks)$/i, '')
    .replace(/[\s.!?,]+$/g, '')
    .trim();

  if (clean.length < 4) clean = original;
  const short = clean.length > 80 ? `${clean.slice(0, 77).trimEnd()}...` : clean;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

async function runLocalSupport({ client, conversationId, text, existingProjects, startedAt, history = [] }) {
  const clean = text.replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  const recentReplies = extractRecentReplies(history);
  const isGreetingOnly = clean.length <= 60 && GREETING_ONLY_PATTERN.test(clean) && !REQUEST_HINTS.some((word) => lower.includes(word));
  const isThanksOnly = !isGreetingOnly && clean.length <= 60 && THANKS_ONLY_PATTERN.test(clean);
  const smallTalkKind = !isGreetingOnly && !isThanksOnly ? detectSmallTalk(clean) : null;

  if (isGreetingOnly || isThanksOnly || smallTalkKind) {
    const intent = isGreetingOnly ? 'greeting' : isThanksOnly ? 'thanks' : 'smalltalk';
    const reply = composeLocalReply({
      client,
      text: clean,
      category: intent,
      recentReplies,
      smallTalkKind,
    });
    await logActivity({
      clientId: client.id,
      conversationId,
      agent: 'client_support',
      action: 'reply_generated',
      status: 'success',
      input: { text: truncate(clean, 300) },
      output: { mode: 'local', request_created: false, intent },
      summary: isGreetingOnly
        ? 'Balasan sapaan dibuat dalam mode lokal (OpenAI belum dikonfigurasi).'
        : isThanksOnly
          ? 'Balasan ucapan terima kasih/konfirmasi dibuat dalam mode lokal.'
          : 'Balasan obrolan ringan dibuat dalam mode lokal.',
      durationMs: Date.now() - startedAt,
    });
    return { reply, mode: 'local', request: null, toolCalls: 0, autoProject: null };
  }

  const category = detectCategory(clean);
  const relatedProject =
    category === 'new_project' ? null : existingProjects.find((project) => project.status !== 'cancelled') || null;

  const request = await createRequest({
    client_id: client.id,
    conversation_id: conversationId,
    project_id: relatedProject ? relatedProject.id : null,
    title: makeLocalTitle(clean),
    request_text: clean,
    category,
    source: 'whatsapp',
  });

  // Permintaan proyek baru langsung dibuatkan proyek dan dibangun otomatis di background.
  let autoProject = null;
  if (category === 'new_project') {
    autoProject = await autoCreateProjectFromRequest(request, { trigger: 'whatsapp_local' });
  }

  const finalRequest = autoProject?.request ?? request;
  const reply = composeLocalReply({
    client,
    text: clean,
    category,
    existingProjects,
    request: finalRequest,
    autoProject,
    recentReplies,
  });

  const autoSummary = summarizeAutoProject(autoProject);
  const autoCreated = Boolean(autoProject?.created && autoProject.project);

  await logActivity({
    clientId: client.id,
    conversationId,
    projectId: autoCreated ? autoProject.project.id : relatedProject?.id ?? null,
    agent: 'client_support',
    action: 'reply_generated',
    status: 'success',
    input: { text: truncate(clean, 300), detected_category: category },
    output: {
      mode: 'local',
      request_id: finalRequest.id,
      request_created: true,
      linked_project_id: relatedProject?.id ?? autoProject?.project?.id ?? null,
      auto_project: autoSummary,
    },
    summary: autoCreated
      ? `Mode lokal: permintaan #${finalRequest.id} (new_project) dicatat; proyek #${autoProject.project.id} dibuat otomatis dan build dimulai.`
      : `Mode lokal: permintaan #${finalRequest.id} (${category}) dicatat dan balasan dibuat.`,
    durationMs: Date.now() - startedAt,
  });

  return { reply, mode: 'local', request: finalRequest, toolCalls: 0, autoProject };
}

/**
 * Menghasilkan balasan AI untuk satu pesan client.
 * - Jika OPENAI_API_KEY tersedia: memakai Function Calling (create_project_request, dll).
 * - Jika tidak: mode lokal yang tetap mencatat permintaan nyata ke database dan membalas secara wajar.
 */
export async function handleIncomingClientMessage({ clientId, conversationId, history = [], text, messageType = 'text' }) {
  const startedAt = Date.now();
  const client = await getClientById(clientId);

  if (messageType !== 'text') {
    const reply =
      'Mohon maaf, saat ini kami hanya dapat memproses pesan teks. Silakan tuliskan kebutuhan atau kendala Anda dalam bentuk pesan teks agar dapat kami catat dan tindak lanjuti.';
    await logActivity({
      clientId: client.id,
      conversationId,
      agent: 'client_support',
      action: 'reply_generated',
      status: 'info',
      input: { message_type: messageType },
      output: { mode: 'auto', request_created: false },
      summary: 'Pesan non-teks diarahkan untuk mengirim teks.',
      durationMs: Date.now() - startedAt,
    });
    return { reply, mode: 'auto', request: null, toolCalls: 0, autoProject: null };
  }

  const existingProjects = await getClientProjects(client.id);

  if (!isAiEnabled()) {
    return runLocalSupport({ client, conversationId, text, existingProjects, startedAt, history });
  }

  const messages = buildHistoryMessages(history, text);
  const systemPrompt = buildClientSupportPrompt({
    client,
    projects: existingProjects,
    operatingHours: getOperatingHoursStatus(),
  });
  const toolState = { autoProject: null, request: null };
  const executeTool = createClientToolExecutor({ client, conversationId, toolState });

  const result = await runToolLoop({
    agent: 'client_support',
    clientId: client.id,
    conversationId,
    systemPrompt,
    messages,
    tools: CLIENT_TOOLS,
    executeTool,
    maxIterations: 6,
    temperature: 0.5,
  });

  const rawReply =
    (result.content || '').trim() ||
    'Terima kasih, pesan Anda sudah kami terima. Tim kami akan segera menindaklanjuti.';
  // Bersihkan pengulangan kalimat dan pastikan balasan tidak sama persis dengan balasan sebelumnya.
  const reply = polishReplyText(rawReply, extractRecentReplies(history));

  await logActivity({
    clientId: client.id,
    conversationId,
    agent: 'client_support',
    action: 'reply_generated',
    status: result.exhausted ? 'warning' : 'success',
    input: { history_count: messages.length },
    output: {
      mode: 'openai',
      model: undefined,
      iterations: result.iterations,
      tool_calls: result.totalToolCalls,
      exhausted: result.exhausted,
      auto_project: summarizeAutoProject(toolState.autoProject),
    },
    summary: `Balasan AI dibuat (${result.iterations} iterasi, ${result.totalToolCalls} tool call).`,
    durationMs: Date.now() - startedAt,
  });

  return {
    reply,
    mode: 'openai',
    request: toolState.request ?? null,
    toolCalls: result.totalToolCalls,
    exhausted: result.exhausted,
    autoProject: toolState.autoProject ?? null,
  };
}

export async function ensureClientForTest(phone, name) {
  // Helper tidak dipakai produksi; dipertahankan untuk kemudahan pengujian manual.
  const { findOrCreateClientByPhone } = await import('../services/clientService.js');
  const client = await findOrCreateClientByPhone(phone, name);
  if (!client) throw new AppError(500, 'Gagal menyiapkan client.');
  return client;
}
