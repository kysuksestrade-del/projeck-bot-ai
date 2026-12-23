import fs from 'node:fs/promises';
import path from 'node:path';
import { query } from '../config/database.js';
import { badRequest, notFound } from '../utils/errors.js';
import { getProjectAbsolutePath } from '../utils/projectPaths.js';
import { listProjectFiles, readProjectFile, writeProjectFile } from '../tools/projectTools.js';
import { detectLanguage } from './projectFileService.js';
import { logActivity } from './activityLogService.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });
}

/**
 * File awal yang selalu dibuat saat proyek dibuat, agar folder proyek tidak kosong
 * dan pratinjau sudah bisa dibuka sebelum build dijalankan. Saat build dijalankan,
 * file-file ini akan ditimpa oleh hasil generate website lengkap.
 */
export function buildStarterFiles(project = {}) {
  const rawName = String(project.name || 'Proyek Website').trim() || 'Proyek Website';
  const name = escapeHtml(rawName);
  const descriptionText = String(project.description || project.requirements || '').trim();
  const description = escapeHtml(descriptionText || 'Website proyek ini sedang disiapkan.');
  const slug = escapeHtml(project.slug || '');
  const status = escapeHtml(project.status || 'planning');

  return {
    'README.md': `# ${rawName}

${descriptionText || 'Proyek website ini sedang disiapkan.'}

- Slug: \`${project.slug || ''}\`
- Status awal: ${project.status || 'planning'}

## File awal
File awal berikut dibuat otomatis agar folder proyek tidak kosong dan dapat langsung diubah admin:
- \`public/index.html\`
- \`public/styles.css\`
- \`public/app.js\`

Jalankan build proyek untuk menghasilkan website lengkap (frontend, backend, database, dan pengujian otomatis).
`,
    'public/index.html': `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${name}</title>
  <link rel="stylesheet" href="./styles.css">
</head>
<body>
  <main class="starter">
    <span class="badge" data-slug="${slug}">Status: ${status}</span>
    <h1>${name}</h1>
    <p>${description}</p>
    <p class="note">Halaman awal ini dibuat otomatis. Anda dapat mengubahnya melalui dashboard admin atau menjalankan build proyek.</p>
  </main>
  <script src="./app.js"></script>
</body>
</html>
`,
    'public/styles.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background: linear-gradient(135deg, #0f172a, #1e3a8a);
  color: #0f172a;
}
.starter {
  width: min(640px, 100%);
  padding: 32px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
}
.badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 12px;
  font-weight: 600;
}
h1 { margin: 14px 0 10px; font-size: clamp(1.5rem, 4vw, 2.2rem); }
p { margin: 0 0 12px; line-height: 1.6; color: #334155; }
.note { font-size: 0.85rem; color: #64748b; margin-bottom: 0; }
`,
    'public/app.js': `// File awal proyek. Dapat diubah admin melalui dashboard.
document.documentElement.dataset.projectReady = 'true';
`,
  };
}

/**
 * Memastikan folder proyek dan file-file awal benar-benar ada di disk.
 * File yang sudah ada TIDAK ditimpa, sehingga perubahan admin/build aman.
 */
export async function ensureProjectStarterFiles(project, { actor = 'system' } = {}) {
  const directory = getProjectAbsolutePath(project);
  await fs.mkdir(path.join(directory, 'public'), { recursive: true });
  const starters = buildStarterFiles(project);
  const created = [];
  const existing = [];

  for (const [filePath, content] of Object.entries(starters)) {
    const absolute = path.join(directory, ...filePath.split('/'));
    let exists = true;
    try {
      await fs.access(absolute);
    } catch {
      exists = false;
    }
    if (exists) {
      existing.push(filePath);
      continue;
    }
    await writeProjectFile(project, filePath, content, { description: 'File awal proyek dibuat otomatis.' });
    created.push(filePath);
  }

  if (created.length) {
    await logActivity({
      projectId: project.id,
      clientId: project.client_id,
      agent: actor,
      action: 'ensure_project_files',
      status: 'success',
      input: { project_id: project.id, slug: project.slug },
      output: { created, existing },
      summary: `File awal proyek dipastikan tersedia di ${directory} (${created.length} dibuat).`,
    });
  }

  return {
    project_id: project.id,
    slug: project.slug,
    directory,
    created,
    existing,
  };
}

/** Daftar file proyek di disk (digabung dengan catatan project_files). */
export async function listProjectWorkspaceFiles(project) {
  const directory = getProjectAbsolutePath(project);
  let diskFiles = [];
  try {
    const listed = await listProjectFiles(project);
    diskFiles = Array.isArray(listed.files) ? listed.files : [];
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const records = await query('SELECT * FROM project_files WHERE project_id = ?', [project.id]);
  const recordMap = new Map(records.map((record) => [record.file_path, record]));
  const files = [];
  for (const filePath of diskFiles) {
    let stat = null;
    try {
      stat = await fs.stat(path.join(directory, ...filePath.split('/')));
    } catch {
      stat = null;
    }
    const record = recordMap.get(filePath);
    files.push({
      file_path: filePath,
      language: detectLanguage(filePath),
      size_bytes: stat?.size ?? record?.size_bytes ?? 0,
      updated_at: stat?.mtime ? stat.mtime.toISOString() : record?.updated_at ?? null,
      recorded: Boolean(record),
      last_action: record?.last_action ?? null,
    });
  }
  const onDisk = new Set(diskFiles);
  const missing_on_disk = records
    .filter((record) => !onDisk.has(record.file_path))
    .map((record) => ({
      file_path: record.file_path,
      last_action: record.last_action,
      size_bytes: record.size_bytes,
    }));
  return {
    project_id: project.id,
    slug: project.slug,
    directory,
    count: files.length,
    files,
    missing_on_disk,
  };
}

/** Membaca isi file proyek untuk editor admin. */
export async function getProjectFileContent(project, filePath) {
  try {
    const file = await readProjectFile(project, filePath);
    return {
      file_path: file.file_path,
      content: file.content,
      lines: file.lines,
      size_bytes: Buffer.byteLength(file.content, 'utf8'),
      language: detectLanguage(file.file_path),
    };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      throw notFound(`File "${filePath}" belum ada di folder proyek. Jalankan "Pastikan File" atau simpan file baru terlebih dahulu.`);
    }
    throw error;
  }
}

/**
 * Menyimpan perubahan file oleh admin (buat baru atau timpa isi file).
 * Divalidasi tetap di dalam folder proyek, dicatat ke project_files dan ai_activity_logs.
 */
export async function saveProjectFileByAdmin(project, { filePath, content, description = null } = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw badRequest('file_path wajib diisi.');
  if (typeof content !== 'string') throw badRequest('content wajib berupa string.');
  const startedAt = Date.now();
  try {
    const result = await writeProjectFile(project, filePath, content, {
      description: typeof description === 'string' && description.trim()
        ? description.trim().slice(0, 300)
        : 'Diubah oleh admin melalui dashboard.',
    });
    await logActivity({
      projectId: project.id,
      clientId: project.client_id,
      agent: 'admin',
      action: 'file_edit',
      toolName: 'write_project_file',
      status: 'success',
      input: { file_path: result.file_path, content_length: content.length },
      output: { action: result.action, size_bytes: result.size_bytes },
      summary: `Admin ${result.action === 'created' ? 'membuat' : 'mengubah'} file ${result.file_path}.`,
      durationMs: Date.now() - startedAt,
    });
    return result;
  } catch (error) {
    await logActivity({
      projectId: project.id,
      clientId: project.client_id,
      agent: 'admin',
      action: 'file_edit',
      toolName: 'write_project_file',
      status: 'failed',
      input: {
        file_path: typeof filePath === 'string' ? filePath.slice(0, 300) : null,
        content_length: typeof content === 'string' ? content.length : 0,
      },
      output: { error: error.message },
      summary: `Gagal menyimpan file proyek: ${error.message}`,
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
}
