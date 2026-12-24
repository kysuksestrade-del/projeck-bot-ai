import config from '../config/env.js';
import { query } from '../config/database.js';
import { conflict } from '../utils/errors.js';
import { requireString, truncate } from '../utils/helpers.js';
import { isAiEnabled, runToolLoop } from '../services/openaiService.js';
import { getProjectById, updateProject } from '../services/projectService.js';
import { getClientById } from '../services/clientService.js';
import { createReport } from '../services/reportService.js';
import { logActivity } from '../services/activityLogService.js';
import { prepareDeploymentFiles } from '../services/deploymentService.js';
import { pushProjectToGitHub } from '../services/githubService.js';
import { sendProjectUpdate } from '../services/whatsappService.js';
import { createProjectToolExecutor } from '../tools/projectTools.js';
import { ensureProjectStarterFiles } from '../services/projectWorkspaceService.js';
import { buildLocalWebsite } from './localProjectBuilder.js';
import { formatLocalPlanLines } from './localProjectPlanner.js';
import { formatQualityGateLines, summarizeQualityGate } from './localQualityGate.js';
import { CODING_TOOLS, buildDeveloperPrompt, buildProblemSolvingPrompt } from './prompts.js';

const activeJobs = new Map();

function summarizeTests(tests) {
  return {
    passed: tests?.passed === true,
    tests: Number(tests?.tests ?? 0),
    passedCount: Number(tests?.passedCount ?? 0),
    failedCount: Number(tests?.failedCount ?? 0),
    exitCode: tests?.exitCode ?? null,
    timedOut: Boolean(tests?.timedOut),
    durationMs: Number(tests?.durationMs ?? 0),
  };
}

function formatTestFailure(tests) {
  if (!tests) return 'Belum ada hasil pengujian.';
  if (tests.error) return `Error tool: ${tests.error}`;
  if (tests.stderr && tests.stderr.trim()) return truncate(tests.stderr, 2500);
  if (tests.stdout && tests.stdout.trim()) return truncate(tests.stdout, 2500);
  return `Pengujian tidak lulus (exit code ${tests.exitCode ?? 'tidak diketahui'}).`;
}

function createCodingExecutor(project, agent) {
  return createProjectToolExecutor({
    project,
    agent,
    extraHandlers: {
      publish_project_to_github: async (args = {}) => {
        if (!config.github.enabled) {
          return { error: 'GITHUB_TOKEN belum dikonfigurasi di .env, publikasi GitHub tidak dapat dilakukan.' };
        }
        const result = await pushProjectToGitHub(project.id, {
          repo_name: args.repo_name,
          private: args.private,
        });
        return {
          ok: true,
          repo_url: result.repo_url,
          branch: result.branch,
          commit_sha: result.commit_sha,
          files_committed: result.files_committed,
        };
      },
    },
  });
}

async function runCodingAgent({ project, executeTool, agent, systemPrompt, taskPrompt, maxIterations }) {
  const baseMessages = [{ role: 'user', content: taskPrompt }];
  const first = await runToolLoop({
    agent,
    projectId: project.id,
    clientId: project.client_id,
    systemPrompt,
    messages: baseMessages,
    tools: CODING_TOOLS,
    executeTool,
    maxIterations,
    temperature: 0.2,
  });

  let iterations = first.iterations;
  let totalToolCalls = first.totalToolCalls;
  let reply = first.content || '';
  let repairUsed = false;

  let tests = executeTool.getLastTestRun();
  if (!tests) {
    const direct = await executeTool('run_project_tests', {});
    tests = executeTool.getLastTestRun() ?? direct;
  }

  if (tests?.passed !== true) {
    repairUsed = true;
    const repairMessages = [
      ...baseMessages,
      { role: 'assistant', content: reply || 'Saya akan memeriksa hasil pengujian.' },
      {
        role: 'user',
        content:
          'Pengujian otomatis belum lulus. Perbaiki file yang diperlukan berdasarkan output berikut, lalu panggil run_project_tests ' +
          'dan pastikan hasilnya passed true sebelum memberi jawaban akhir. Jangan mengklaim selesai jika masih gagal.\n\n' +
          formatTestFailure(tests),
      },
    ];
    const repair = await runToolLoop({
      agent,
      projectId: project.id,
      clientId: project.client_id,
      systemPrompt,
      messages: repairMessages,
      tools: CODING_TOOLS,
      executeTool,
      maxIterations: Math.min(6, Math.max(2, maxIterations)),
      temperature: 0.2,
    });
    iterations += repair.iterations;
    totalToolCalls += repair.totalToolCalls;
    if (repair.content) reply = repair.content;

    const afterRepair = await executeTool('run_project_tests', {});
    tests = executeTool.getLastTestRun() ?? afterRepair;
  }

  return { reply, tests, iterations, totalToolCalls, repairUsed };
}

function buildBuildReportContent({
  project,
  client,
  mode,
  reply,
  tests,
  files,
  stagingUrl,
  iterations,
  totalToolCalls,
  repairUsed,
  instructions,
  deploymentFiles,
  plan = null,
  qualityGate = null,
}) {
  const testSummary = summarizeTests(tests);
  return [
    `# Laporan Pembangunan Website: ${project.name}`,
    '',
    '## Informasi Proyek',
    `- Client: ${client.name || client.business_name || client.wa_phone}`,
    `- Proyek: ${project.name} (${project.slug})`,
    `- Status akhir: ${testSummary.passed ? 'SELESAI - lulus pengujian' : 'BELUM SELESAI - pengujian tidak lulus'}`,
    `- Mode pengerjaan: ${mode === 'openai' ? `OpenAI (${config.openai.model})` : 'Generator lokal (OpenAI belum dikonfigurasi)'}`,
    `- Instruksi tambahan admin: ${instructions || '-'}`,
    '',
    '## File Proyek',
    ...(files.length ? files.map((file) => `- ${file}`) : ['- (tidak ada file yang tercatat)']),
    '',
    ...(plan ? ['## Rencana & Skill Lokal', ...formatLocalPlanLines(plan), ''] : []),
    ...(qualityGate ? ['## Quality Gate Lokal', ...formatQualityGateLines(qualityGate), ''] : []),
    '## Hasil Pengujian Otomatis',
    `- Status: ${testSummary.passed ? 'LULUS' : 'GAGAL'}`,
    `- Total test: ${testSummary.tests}`,
    `- Lulus: ${testSummary.passedCount}`,
    `- Gagal: ${testSummary.failedCount}`,
    `- Durasi: ${testSummary.durationMs} ms`,
    ...(!testSummary.passed ? ['- Detail kegagalan:', ...formatTestFailure(tests).split('\n').map((line) => `  ${line}`)] : []),
    '',
    '## Ringkasan Pekerjaan Agen',
    reply || '-',
    '',
    '## Deployment',
    `- URL pratinjau: ${stagingUrl}`,
    `- File deployment: ${deploymentFiles.length ? deploymentFiles.join(', ') : 'belum disiapkan'}`,
    '- Deployment production memerlukan persetujuan admin melalui dashboard.',
    '',
    '## Catatan Proses',
    `- Iterasi agen: ${iterations}`,
    `- Total tool call: ${totalToolCalls}`,
    `- Perbaikan otomatis setelah test gagal: ${repairUsed ? 'ya' : 'tidak'}`,
  ].join('\n');
}

async function notifyClient(projectId, text) {
  try {
    return await sendProjectUpdate(projectId, text);
  } catch (error) {
    console.error(`[notification] Gagal menyiapkan notifikasi proyek #${projectId}: ${error.message}`);
    return { delivery: { sent: false, error: error.message }, message: null };
  }
}

async function executeProjectBuild(projectId, { instructions = '', trigger = 'admin' } = {}) {
  const startedAt = Date.now();
  const agent = 'developer_agent';
  const project = await getProjectById(projectId);
  const client = await getClientById(project.client_id);
  const mode = isAiEnabled() ? 'openai' : 'local';

  await updateProject(projectId, { status: 'in_progress' });
  await query(
    "UPDATE project_requests SET status = 'in_progress' WHERE project_id = ? AND status IN ('new', 'reviewed', 'approved')",
    [projectId],
  );
  await logActivity({
    projectId,
    clientId: project.client_id,
    agent,
    action: 'build_project',
    status: 'info',
    input: { trigger, mode, instructions: truncate(instructions, 500) },
    summary: `Pembangunan proyek "${project.name}" dimulai (mode ${mode}).`,
  });

  try {
    // Pastikan file awal proyek tersedia di disk sebelum agen mulai bekerja (tidak menimpa file yang sudah ada).
    await ensureProjectStarterFiles(project, { actor: 'developer_agent' });
    const executeTool = createCodingExecutor(project, agent);
    let reply;
    let tests;
    let iterations = 0;
    let totalToolCalls = 0;
    let repairUsed = false;
    let localResult = null;

    if (mode === 'openai') {
      const systemPrompt = buildDeveloperPrompt({ project, client, instructions });
      const taskPrompt =
        `Bangun website lengkap untuk proyek "${project.name}" sesuai data proyek dan standar teknis pada system prompt. ` +
        'Mulai dengan membuat seluruh file yang diperlukan, lalu jalankan pengujian dan perbaiki sampai lulus. ' +
        'Setelah selesai, berikan ringkasan singkat hasil pekerjaan dan pengujian yang sebenarnya.';
      const run = await runCodingAgent({
        project,
        executeTool,
        agent,
        systemPrompt,
        taskPrompt,
        maxIterations: config.openai.maxIterations,
      });
      reply = run.reply || 'Agen selesai menjalankan pekerjaan.';
      iterations = run.iterations;
      totalToolCalls = run.totalToolCalls;
      repairUsed = run.repairUsed;
    } else {
      const local = await buildLocalWebsite({ project, client, executeTool });
      reply = local.summary;
      iterations = 1;
      localResult = local;
    }

    // Verifikasi akhir selalu dijalankan ulang terhadap kondisi file terbaru.
    const finalDirect = await executeTool('run_project_tests', {});
    tests = executeTool.getLastTestRun() ?? finalDirect;
    const testsPassed = tests?.passed === true;

    const stagingUrl = `${config.appBaseUrl}/preview/${project.slug}/`;

    if (!testsPassed) {
      await updateProject(projectId, { status: 'on_hold' });
      const filesResult = await executeTool('list_project_files', {});
      const files = Array.isArray(filesResult?.files) ? filesResult.files : [];
      const report = await createReport({
        project_id: projectId,
        report_type: 'project',
        title: `Build Belum Lulus Pengujian: ${project.name}`,
        summary: 'Pengujian otomatis belum lulus. Proyek ditandai on_hold dan belum dapat dinyatakan selesai.',
        content: buildBuildReportContent({
          project,
          client,
          mode,
          reply,
          tests,
          files,
          stagingUrl,
          iterations,
          totalToolCalls,
          repairUsed,
          instructions,
          deploymentFiles: [],
          plan: localResult?.plan ?? null,
          qualityGate: localResult?.qualityGate ?? null,
        }),
        status: 'draft',
        metadata: {
          mode,
          trigger,
          tests: summarizeTests(tests),
          files,
          iterations,
          tool_calls: totalToolCalls,
          repair_used: repairUsed,
          app_type: localResult?.appType ?? null,
          quality_gate: summarizeQualityGate(localResult?.qualityGate),
        },
      });

      await logActivity({
        projectId,
        clientId: project.client_id,
        agent,
        action: 'build_project',
        status: 'failed',
        input: { trigger, mode },
        output: { tests: summarizeTests(tests), report_id: report.id },
        summary: `Build proyek "${project.name}" belum lulus pengujian (${tests?.passedCount ?? 0}/${tests?.tests ?? 0}).`,
        durationMs: Date.now() - startedAt,
      });

      await notifyClient(
        projectId,
        `Halo${client.name ? ` ${client.name}` : ''}, pembangunan website "${project.name}" masih memerlukan penyesuaian teknis karena pengujian otomatis belum lulus. Tim kami akan menindaklanjuti sebelum website diserahkan kepada Anda.`,
      );

      return {
        success: false,
        resolved: false,
        project_id: projectId,
        report_id: report.id,
        mode,
        tests: summarizeTests(tests),
        reply,
      };
    }

    await updateProject(projectId, { status: 'completed', staging_url: stagingUrl });
    const refreshed = await getProjectById(projectId);

    let deploymentFiles = [];
    try {
      const prep = await prepareDeploymentFiles(refreshed, {
        writeFile: (filePath, content) =>
          executeTool('write_project_file', {
            file_path: filePath,
            content,
            description: 'Disiapkan otomatis untuk deployment.',
          }),
      });
      deploymentFiles = prep.files;
    } catch (deployError) {
      await logActivity({
        projectId,
        clientId: project.client_id,
        agent: 'deployment',
        action: 'prepare_deployment',
        status: 'warning',
        output: { error: deployError.message },
        summary: truncate(`Persiapan deployment gagal: ${deployError.message}`, 300),
      });
    }

    let githubResult = null;
    if (config.github.autoPush && config.github.enabled) {
      try {
        githubResult = await pushProjectToGitHub(projectId, {});
      } catch (githubError) {
        await logActivity({
          projectId,
          clientId: project.client_id,
          agent: 'github',
          action: 'publish_repository',
          status: 'warning',
          output: { error: githubError.message },
          summary: truncate(`Auto-push GitHub gagal: ${githubError.message}`, 300),
        });
      }
    }

    const filesResult = await executeTool('list_project_files', {});
    const files = Array.isArray(filesResult?.files) ? filesResult.files : [];

    const report = await createReport({
      project_id: projectId,
      report_type: 'project',
      title: `Laporan Proyek: ${project.name}`,
      summary: `Website "${project.name}" selesai dibangun dan lulus ${tests.passedCount}/${tests.tests} pengujian otomatis (${mode === 'openai' ? 'OpenAI' : 'generator lokal'}).`,
      content: buildBuildReportContent({
        project,
        client,
        mode,
        reply,
        tests,
        files,
        stagingUrl,
        iterations,
        totalToolCalls,
        repairUsed,
        instructions,
        deploymentFiles,
        plan: localResult?.plan ?? null,
        qualityGate: localResult?.qualityGate ?? null,
      }),
      status: 'final',
      metadata: {
        mode,
        model: mode === 'openai' ? config.openai.model : null,
        trigger,
        tests: summarizeTests(tests),
        files,
        staging_url: stagingUrl,
        iterations,
        tool_calls: totalToolCalls,
        repair_used: repairUsed,
        deployment_files: deploymentFiles,
        github: githubResult ? { repo_url: githubResult.repo_url, commit_sha: githubResult.commit_sha } : null,
        app_type: localResult?.appType ?? null,
        quality_gate: summarizeQualityGate(localResult?.qualityGate),
      },
    });

    await query("UPDATE project_requests SET status = 'completed' WHERE project_id = ? AND status = 'in_progress'", [
      projectId,
    ]);

    await logActivity({
      projectId,
      clientId: project.client_id,
      agent,
      action: 'build_project',
      status: 'success',
      input: { trigger, mode },
      output: { tests: summarizeTests(tests), report_id: report.id, files_count: files.length, staging_url: stagingUrl },
      summary: `Proyek "${project.name}" selesai dan lulus ${tests.passedCount}/${tests.tests} pengujian otomatis.`,
      durationMs: Date.now() - startedAt,
    });

    await notifyClient(
      projectId,
      `Halo${client.name ? ` ${client.name}` : ''}, kabar baik! Website "${project.name}" telah selesai dibangun dan lulus pengujian otomatis (${tests.passedCount}/${tests.tests} test). Pratinjau: ${stagingUrl} — tim kami akan menindaklanjuti proses deployment.`,
    );

    return {
      success: true,
      resolved: true,
      project_id: projectId,
      report_id: report.id,
      mode,
      tests: summarizeTests(tests),
      files,
      staging_url: stagingUrl,
      reply,
    };
  } catch (error) {
    console.error(`[developer-agent] Build proyek #${projectId} gagal: ${error.message}`);
    await updateProject(projectId, { status: 'on_hold' }).catch(() => {});

    let reportId = null;
    try {
      const report = await createReport({
        project_id: projectId,
        report_type: 'project',
        title: `Build Gagal: ${project.name}`,
        summary: `Terjadi kesalahan saat membangun proyek: ${truncate(error.message, 300)}`,
        content: `# Build Gagal\n\n- Proyek: ${project.name}\n- Mode: ${mode}\n- Error: ${error.message}\n\nProyek ditandai on_hold. Periksa ai_activity_logs untuk detail dan coba lagi setelah masalah diperbaiki.`,
        status: 'draft',
        metadata: { mode, trigger, error: error.message, tests: summarizeTests(null) },
      });
      reportId = report.id;
    } catch (reportError) {
      console.error(`[developer-agent] Gagal membuat laporan kegagalan: ${reportError.message}`);
    }

    await logActivity({
      projectId,
      clientId: project.client_id,
      agent,
      action: 'build_project',
      status: 'failed',
      input: { trigger, mode },
      output: { error: error.message, report_id: reportId },
      summary: truncate(`Build proyek gagal: ${error.message}`, 300),
      durationMs: Date.now() - startedAt,
    });

    await notifyClient(
      projectId,
      `Halo${client.name ? ` ${client.name}` : ''}, pembangunan website "${project.name}" mengalami kendala teknis dan sedang ditangani tim kami. Kami akan mengabari perkembangan berikutnya.`,
    );

    return {
      success: false,
      resolved: false,
      project_id: projectId,
      report_id: reportId,
      mode,
      error: error.message,
    };
  }
}

function buildFixReportContent({ project, client, issue, mode, reply, tests, reportState }) {
  const testSummary = summarizeTests(tests);
  return [
    `# Laporan Perbaikan Masalah: ${project.name}`,
    '',
    '## Informasi',
    `- Client: ${client.name || client.business_name || client.wa_phone}`,
    `- Proyek: ${project.name} (${project.slug})`,
    `- Status perbaikan: ${reportState}`,
    `- Mode: ${mode === 'openai' ? `OpenAI (${config.openai.model})` : 'Mode lokal (OpenAI belum dikonfigurasi)'}`,
    '',
    '## Laporan Masalah',
    issue,
    '',
    '## Hasil Pengujian Otomatis',
    `- Status: ${testSummary.passed ? 'LULUS' : 'GAGAL'}`,
    `- Total test: ${testSummary.tests}`,
    `- Lulus: ${testSummary.passedCount}`,
    `- Gagal: ${testSummary.failedCount}`,
    ...(!testSummary.passed ? ['- Detail kegagalan:', ...formatTestFailure(tests).split('\n').map((line) => `  ${line}`)] : []),
    '',
    '## Analisis & Tindakan',
    reply || '-',
  ].join('\n');
}

async function executeProjectFix(projectId, { issue, requestId = null, trigger = 'admin', notify = true } = {}) {
  const startedAt = Date.now();
  const agent = 'problem_solver';
  const issueText = requireString(issue, 'Laporan masalah', { min: 5, max: 8000 });
  const project = await getProjectById(projectId);
  const client = await getClientById(project.client_id);

  if (project.status === 'cancelled') throw conflict('Proyek yang dibatalkan tidak dapat diperbaiki.');

  let linkedRequest = null;
  if (requestId !== null && requestId !== undefined && requestId !== '') {
    const rows = await query('SELECT * FROM project_requests WHERE id = ? AND project_id = ? LIMIT 1', [requestId, projectId]);
    if (!rows.length) throw conflict('Permintaan terkait tidak ditemukan pada proyek ini.');
    linkedRequest = rows[0];
    await query("UPDATE project_requests SET status = 'in_progress' WHERE id = ?", [linkedRequest.id]);
  }

  const previousStatus = project.status;
  const mode = isAiEnabled() ? 'openai' : 'local';

  await logActivity({
    projectId,
    clientId: project.client_id,
    agent,
    action: 'solve_problem',
    status: 'info',
    input: { trigger, mode, request_id: linkedRequest?.id ?? null, issue: truncate(issueText, 500) },
    summary: `Analisis masalah proyek "${project.name}" dimulai (mode ${mode}).`,
  });

  if (mode === 'local') {
    const executeTool = createCodingExecutor(project, agent);
    const listed = await executeTool('list_project_files', {});
    const direct = await executeTool('run_project_tests', {});
    const tests = executeTool.getLastTestRun() ?? direct;
    const files = Array.isArray(listed?.files) ? listed.files : [];

    const report = await createReport({
      project_id: projectId,
      report_type: 'bug_fix',
      title: `Belum Diperbaiki Otomatis: ${truncate(issueText, 120)}`,
      summary:
        'OPENAI_API_KEY belum dikonfigurasi sehingga analisis dan perbaikan bug otomatis tidak dapat dijalankan. Pemeriksaan file dan pengujian otomatis tetap dilakukan; masalah belum diperbaiki.',
      content: buildFixReportContent({
        project,
        client,
        issue: issueText,
        mode,
        reply:
          'Mode lokal tidak memiliki kemampuan analisis kode untuk memperbaiki bug secara otomatis. ' +
          `Daftar file yang diperiksa: ${files.join(', ') || '(tidak ada)'}. ` +
          'Aktifkan OPENAI_API_KEY agar agen dapat menganalisis dan memperbaiki masalah, atau tangani secara manual.',
        tests,
        reportState: 'BELUM DIPERBAIKI (perlu tindakan manual / aktifkan OPENAI_API_KEY)',
      }),
      status: 'draft',
      metadata: { mode, trigger, request_id: linkedRequest?.id ?? null, issue: issueText, tests: summarizeTests(tests), files },
    });

    await logActivity({
      projectId,
      clientId: project.client_id,
      agent,
      action: 'solve_problem',
      status: 'warning',
      input: { trigger, mode },
      output: { resolved: false, report_id: report.id, tests: summarizeTests(tests) },
      summary: 'Mode lokal tidak dapat memperbaiki bug otomatis; laporan draft dibuat secara jujur.',
      durationMs: Date.now() - startedAt,
    });

    if (notify) {
      await notifyClient(
        projectId,
        `Halo${client.name ? ` ${client.name}` : ''}, laporan masalah pada proyek "${project.name}" sudah kami terima dan sedang diperiksa tim teknis. Kami akan mengabari setelah ada tindak lanjut.`,
      );
    }

    return {
      resolved: false,
      success: false,
      mode,
      project_id: projectId,
      report_id: report.id,
      tests: summarizeTests(tests),
      reason: 'OPENAI_API_KEY belum dikonfigurasi; perbaikan otomatis tidak dapat dijalankan.',
    };
  }

  await updateProject(projectId, { status: 'in_progress' });
  const executeTool = createCodingExecutor(project, agent);

  try {
    const systemPrompt = buildProblemSolvingPrompt({ project, client, issue: issueText });
    const taskPrompt =
      `Periksa dan perbaiki masalah berikut pada proyek "${project.name}":\n\n${issueText}\n\n` +
      'Ikuti alur wajib pada system prompt: periksa file, temukan akar penyebab, perbaiki, tambahkan test regresi bila perlu, lalu jalankan run_project_tests sampai lulus.';

    const run = await runCodingAgent({
      project,
      executeTool,
      agent,
      systemPrompt,
      taskPrompt,
      maxIterations: config.openai.maxIterations,
    });

    const finalDirect = await executeTool('run_project_tests', {});
    const tests = executeTool.getLastTestRun() ?? finalDirect;
    const listed = await executeTool('list_project_files', {});
    const files = Array.isArray(listed?.files) ? listed.files : [];

    if (tests?.passed === true) {
      const restoredStatus = previousStatus === 'maintenance' ? 'maintenance' : 'completed';
      await updateProject(projectId, { status: restoredStatus });

      let deploymentPrepared = false;
      try {
        const refreshed = await getProjectById(projectId);
        await prepareDeploymentFiles(refreshed, {
          writeFile: (filePath, content) =>
            executeTool('write_project_file', {
              file_path: filePath,
              content,
              description: 'Diperbarui setelah perbaikan bug.',
            }),
        });
        deploymentPrepared = true;
      } catch (deployError) {
        await logActivity({
          projectId,
          clientId: project.client_id,
          agent: 'deployment',
          action: 'prepare_deployment',
          status: 'warning',
          output: { error: deployError.message },
          summary: truncate(`Persiapan deployment gagal setelah perbaikan: ${deployError.message}`, 300),
        });
      }

      const report = await createReport({
        project_id: projectId,
        report_type: 'bug_fix',
        title: `Perbaikan Selesai: ${truncate(issueText, 120)}`,
        summary: `Masalah diperbaiki dan lulus ${tests.passedCount}/${tests.tests} pengujian otomatis.`,
        content: buildFixReportContent({
          project,
          client,
          issue: issueText,
          mode,
          reply: run.reply,
          tests,
          reportState: 'SELESAI - sudah diperbaiki dan lulus pengujian',
        }),
        status: 'final',
        metadata: {
          mode,
          model: config.openai.model,
          trigger,
          request_id: linkedRequest?.id ?? null,
          issue: issueText,
          tests: summarizeTests(tests),
          files,
          iterations: run.iterations,
          tool_calls: run.totalToolCalls,
          deployment_prepared: deploymentPrepared,
        },
      });

      if (linkedRequest) {
        await query("UPDATE project_requests SET status = 'completed' WHERE id = ?", [linkedRequest.id]);
      }

      await logActivity({
        projectId,
        clientId: project.client_id,
        agent,
        action: 'solve_problem',
        status: 'success',
        input: { trigger, mode, request_id: linkedRequest?.id ?? null },
        output: { resolved: true, report_id: report.id, tests: summarizeTests(tests) },
        summary: `Masalah proyek "${project.name}" diperbaiki dan lulus ${tests.passedCount}/${tests.tests} pengujian.`,
        durationMs: Date.now() - startedAt,
      });

      if (notify) {
        await notifyClient(
          projectId,
          `Halo${client.name ? ` ${client.name}` : ''}, masalah yang Anda laporkan pada proyek "${project.name}" sudah diperbaiki dan lulus pengujian otomatis (${tests.passedCount}/${tests.tests} test). Terima kasih sudah melapor.`,
        );
      }

      return {
        resolved: true,
        success: true,
        mode,
        project_id: projectId,
        report_id: report.id,
        tests: summarizeTests(tests),
        reply: run.reply,
      };
    }

    await updateProject(projectId, { status: 'on_hold' });
    const report = await createReport({
      project_id: projectId,
      report_type: 'bug_fix',
      title: `Perbaikan Belum Berhasil: ${truncate(issueText, 120)}`,
      summary: `Perbaikan belum berhasil karena pengujian otomatis belum lulus (${tests?.passedCount ?? 0}/${tests?.tests ?? 0}). Proyek ditandai on_hold.`,
      content: buildFixReportContent({
        project,
        client,
        issue: issueText,
        mode,
        reply: run.reply,
        tests,
        reportState: 'BELUM SELESAI - pengujian belum lulus',
      }),
      status: 'draft',
      metadata: {
        mode,
        model: config.openai.model,
        trigger,
        request_id: linkedRequest?.id ?? null,
        issue: issueText,
        tests: summarizeTests(tests),
        files,
      },
    });

    await logActivity({
      projectId,
      clientId: project.client_id,
      agent,
      action: 'solve_problem',
      status: 'failed',
      input: { trigger, mode, request_id: linkedRequest?.id ?? null },
      output: { resolved: false, report_id: report.id, tests: summarizeTests(tests) },
      summary: `Perbaikan masalah belum berhasil (${tests?.passedCount ?? 0}/${tests?.tests ?? 0} test lulus).`,
      durationMs: Date.now() - startedAt,
    });

    if (notify) {
      await notifyClient(
        projectId,
        `Halo${client.name ? ` ${client.name}` : ''}, laporan masalah pada proyek "${project.name}" masih dalam penanganan teknis karena proses verifikasi belum selesai. Kami akan mengabari setelah perbaikan tuntas.`,
      );
    }

    return {
      resolved: false,
      success: false,
      mode,
      project_id: projectId,
      report_id: report.id,
      tests: summarizeTests(tests),
      reply: run.reply,
    };
  } catch (error) {
    console.error(`[developer-agent] Perbaikan proyek #${projectId} gagal: ${error.message}`);
    await updateProject(projectId, { status: 'on_hold' }).catch(() => {});

    let reportId = null;
    try {
      const report = await createReport({
        project_id: projectId,
        report_type: 'bug_fix',
        title: `Perbaikan Gagal: ${truncate(issueText, 120)}`,
        summary: `Terjadi kesalahan saat memproses perbaikan: ${truncate(error.message, 300)}`,
        content: buildFixReportContent({
          project,
          client,
          issue: issueText,
          mode,
          reply: `Kesalahan teknis: ${error.message}`,
          tests: null,
          reportState: 'BELUM SELESAI - terjadi kesalahan teknis',
        }),
        status: 'draft',
        metadata: { mode, trigger, request_id: linkedRequest?.id ?? null, issue: issueText, error: error.message },
      });
      reportId = report.id;
    } catch (reportError) {
      console.error(`[developer-agent] Gagal membuat laporan kegagalan perbaikan: ${reportError.message}`);
    }

    await logActivity({
      projectId,
      clientId: project.client_id,
      agent,
      action: 'solve_problem',
      status: 'failed',
      input: { trigger, mode },
      output: { error: error.message, report_id: reportId },
      summary: truncate(`Perbaikan masalah gagal: ${error.message}`, 300),
      durationMs: Date.now() - startedAt,
    });

    if (notify) {
      await notifyClient(
        projectId,
        `Halo${client.name ? ` ${client.name}` : ''}, laporan masalah pada proyek "${project.name}" masih dalam penanganan teknis. Kami akan mengabari setelah ada tindak lanjut.`,
      );
    }

    return {
      resolved: false,
      success: false,
      mode,
      project_id: projectId,
      report_id: reportId,
      error: error.message,
    };
  }
}

function launchProjectJob(projectId, runner) {
  const key = Number(projectId);
  if (activeJobs.has(key)) {
    throw conflict('Proyek sedang diproses (build/perbaikan). Tunggu hingga selesai sebelum menjalankan proses lain.');
  }
  const promise = Promise.resolve()
    .then(runner)
    .finally(() => {
      activeJobs.delete(key);
    });
  activeJobs.set(key, promise);
  return promise;
}

export function startProjectBuild(projectId, options = {}) {
  return launchProjectJob(projectId, () => executeProjectBuild(projectId, options));
}

export function startProjectFix(projectId, options = {}) {
  return launchProjectJob(projectId, () => executeProjectFix(projectId, options));
}

export function isProjectBusy(projectId) {
  return activeJobs.has(Number(projectId));
}

export { executeProjectBuild, executeProjectFix };
