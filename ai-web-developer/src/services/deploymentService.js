import { query } from '../config/database.js';
import { AppError, badRequest, conflict } from '../utils/errors.js';
import { getProjectById } from './projectService.js';
import { createReport } from './reportService.js';
import { logActivity } from './activityLogService.js';

function buildDockerfile() {
  return `# Deployment siap produksi - dibuat oleh AI Web Developer Agent
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json ./
COPY backend ./backend
COPY public ./public
COPY database ./database

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

USER node
CMD ["node", "backend/server.js"]
`;
}

const DOCKERIGNORE = `node_modules
.git
.gitignore
data
backups
coverage
*.log
.env
.env.*
!.env.example
`;

function buildDeploymentGuide(project) {
  return `# Panduan Deployment - ${project.name}

Dokumen ini disiapkan otomatis. Deployment ke production WAJIB mendapat persetujuan admin melalui dashboard.

## 1. Prasyarat
- Pengujian proyek lulus (npm test).
- File Dockerfile dan .dockerignore tersedia di root proyek.
- Kredensial production tidak disimpan di repository.

## 2. Build dan uji image secara lokal
    docker build -t ${project.slug}:latest .
    docker run --rm -p 8080:8080 -e PORT=8080 ${project.slug}:latest

Buka http://localhost:8080 dan http://localhost:8080/api/health

## 3. Persetujuan production
1. Admin membuka dashboard dan memilih proyek ini.
2. Klik "Siapkan Deployment" (jika belum), lalu "Ajukan Persetujuan".
3. Setelah persetujuan diberikan, admin menjalankan deployment di provider pilihan (VPS, Render, Railway, Fly.io, dan lain-lain) menggunakan Dockerfile ini.
4. Catat URL production melalui tombol "Tandai Live" di dashboard.

## 4. Setelah live
- Aktifkan tugas maintenance berkala (health check, API check, backup) dari dashboard.
- Simpan URL production pada kolom live_url agar pemeriksaan berkala mengarah ke website sebenarnya.
- Jangan pernah menaruh token atau password di dalam image; gunakan environment variable provider.

## Checklist sebelum production
- [ ] Seluruh test lulus
- [ ] Tidak ada secret di dalam repository
- [ ] Persetujuan admin tercatat
- [ ] Domain/HTTPS diatur di provider
- [ ] Backup database dijadwalkan
`;
}

export async function prepareDeploymentFiles(project, { writeFile }) {
  if (typeof writeFile !== 'function') throw badRequest('Fungsi penulis file tidak tersedia.');
  const startedAt = Date.now();
  const files = {
    Dockerfile: buildDockerfile(),
    '.dockerignore': DOCKERIGNORE,
    'deploy/DEPLOYMENT.md': buildDeploymentGuide(project),
  };

  for (const [filePath, content] of Object.entries(files)) {
    const result = await writeFile(filePath, content);
    if (result?.error) throw new AppError(500, `Gagal menyiapkan file deployment ${filePath}: ${result.error}`);
  }

  await query("UPDATE projects SET deployment_status = 'ready' WHERE id = ?", [project.id]);
  await logActivity({
    projectId: project.id,
    clientId: project.client_id,
    agent: 'deployment',
    action: 'prepare_deployment',
    status: 'success',
    input: { files: Object.keys(files) },
    output: { deployment_status: 'ready' },
    summary: 'File deployment (Dockerfile, .dockerignore, panduan) siap.',
    durationMs: Date.now() - startedAt,
  });

  return { deployment_status: 'ready', files: Object.keys(files) };
}

export async function requestDeploymentApproval(projectId, { requestedBy = 'admin' } = {}) {
  const project = await getProjectById(projectId);
  if (project.deployment_status === 'awaiting_approval') {
    throw conflict('Permintaan persetujuan deployment sudah menunggu keputusan admin.');
  }
  if (project.deployment_status === 'not_ready') {
    throw conflict('Siapkan file deployment terlebih dahulu sebelum mengajukan persetujuan.');
  }
  if (['approved', 'deployed'].includes(project.deployment_status)) {
    throw conflict(`Deployment sudah berstatus "${project.deployment_status}".`);
  }
  if (!['completed', 'maintenance'].includes(project.status)) {
    throw conflict('Proyek harus selesai dan lulus pengujian sebelum diajukan untuk deployment production.');
  }

  await query("UPDATE projects SET deployment_status = 'awaiting_approval' WHERE id = ?", [projectId]);
  const updated = await getProjectById(projectId);
  const report = await createReport({
    project_id: projectId,
    report_type: 'deployment',
    title: `Permintaan Persetujuan Deployment: ${project.name}`,
    summary: `Deployment production untuk "${project.name}" menunggu persetujuan admin (diajukan oleh ${requestedBy}).`,
    content: `# Permintaan Persetujuan Deployment\n\n- Proyek: ${project.name}\n- Diajukan oleh: ${requestedBy}\n- Status: MENUNGGU PERSETUJUAN\n\nDeployment production belum dijalankan. Admin harus menyetujui melalui dashboard sebelum langkah deployment dilanjutkan.`,
    status: 'draft',
    metadata: { deployment_status: 'awaiting_approval', requested_by: requestedBy },
  });

  await logActivity({
    projectId,
    clientId: project.client_id,
    agent: 'deployment',
    action: 'request_deployment_approval',
    status: 'info',
    input: { requested_by: requestedBy },
    output: { deployment_status: 'awaiting_approval', report_id: report.id },
    summary: 'Persetujuan deployment production diminta; belum ada deployment yang dijalankan.',
  });

  return { project: updated, report };
}

export async function approveDeployment(projectId, { approvedBy = 'admin' } = {}) {
  const project = await getProjectById(projectId);
  if (project.deployment_status !== 'awaiting_approval') {
    throw conflict('Deployment tidak berada pada status menunggu persetujuan.');
  }

  await query(
    `UPDATE projects
     SET deployment_status = 'approved', deployment_approved_at = CURRENT_TIMESTAMP, deployment_approved_by = ?
     WHERE id = ?`,
    [approvedBy, projectId],
  );
  const updated = await getProjectById(projectId);
  const report = await createReport({
    project_id: projectId,
    report_type: 'deployment',
    title: `Deployment Disetujui: ${project.name}`,
    summary: `Deployment production disetujui oleh ${approvedBy}. Langkah deployment dapat dijalankan di provider.`,
    content: `# Persetujuan Deployment\n\n- Proyek: ${project.name}\n- Disetujui oleh: ${approvedBy}\n- Waktu: ${new Date().toISOString()}\n\nPersetujuan diberikan. Jalankan deployment menggunakan Dockerfile dan panduan di folder deploy/, lalu catat URL production melalui dashboard.`,
    status: 'final',
    metadata: { deployment_status: 'approved', approved_by: approvedBy },
  });

  await logActivity({
    projectId,
    clientId: project.client_id,
    agent: 'deployment',
    action: 'approve_deployment',
    status: 'success',
    input: { approved_by: approvedBy },
    output: { deployment_status: 'approved', report_id: report.id },
    summary: `Deployment production disetujui oleh ${approvedBy}.`,
  });

  return { project: updated, report };
}

export async function markDeploymentLive(projectId, { liveUrl, approvedBy = 'admin' } = {}) {
  const project = await getProjectById(projectId);
  if (project.deployment_status !== 'approved') {
    throw conflict('Deployment harus disetujui terlebih dahulu sebelum ditandai live.');
  }

  let parsed;
  try {
    parsed = new URL(String(liveUrl ?? ''));
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protokol');
  } catch {
    throw badRequest('live_url harus berupa URL http/https yang valid.');
  }

  await query("UPDATE projects SET deployment_status = 'deployed', live_url = ? WHERE id = ?", [
    parsed.toString(),
    projectId,
  ]);
  const updated = await getProjectById(projectId);
  const report = await createReport({
    project_id: projectId,
    report_type: 'deployment',
    title: `Website Live: ${project.name}`,
    summary: `Website production aktif di ${parsed.toString()} (dicatat oleh ${approvedBy}).`,
    content: `# Website Live\n\n- Proyek: ${project.name}\n- URL production: ${parsed.toString()}\n- Dicatat oleh: ${approvedBy}\n\nAktifkan tugas maintenance berkala agar URL production diperiksa secara otomatis.`,
    status: 'final',
    metadata: { deployment_status: 'deployed', live_url: parsed.toString(), recorded_by: approvedBy },
  });

  await logActivity({
    projectId,
    clientId: project.client_id,
    agent: 'deployment',
    action: 'mark_deployment_live',
    status: 'success',
    input: { recorded_by: approvedBy },
    output: { deployment_status: 'deployed', live_url: parsed.toString() },
    summary: `Website production dicatat live di ${parsed.toString()}.`,
  });

  return { project: updated, report };
}
