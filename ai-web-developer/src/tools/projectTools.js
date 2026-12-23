import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import config from '../config/env.js';
import { badRequest } from '../utils/errors.js';
import { truncate } from '../utils/helpers.js';
import { recordProjectFile } from '../services/projectFileService.js';
import { logActivity } from '../services/activityLogService.js';
import { getProjectAbsolutePath } from '../utils/projectPaths.js';

const IGNORED_DIRS = new Set(['node_modules', '.git']);
const MAX_READ_CHARS = 80000;
const MAX_WRITE_CHARS = 400000;
const MAX_TEST_FILES = 50;
const TEST_FILE_PATTERN = /(^test-.*\.(m?js|cjs)$)|(^test\.(m?js|cjs)$)|(\.test\.(m?js|cjs)$)/i;

export function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '');
}

function getProjectRoot(project) {
  if (!project?.slug) throw badRequest('Konteks proyek tidak valid.');
  return getProjectAbsolutePath(project);
}

function normalizeRelativePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw badRequest('file_path wajib diisi.');
  }
  const raw = relativePath.replace(/\\/g, '/').trim();
  if (raw.includes('\0')) throw badRequest('file_path mengandung karakter tidak valid.');
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || path.isAbsolute(raw)) {
    throw badRequest('file_path harus berupa path relatif di dalam proyek.');
  }
  const segments = raw.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (!segments.length || segments.some((segment) => segment === '..')) {
    throw badRequest('file_path tidak boleh keluar dari folder proyek.');
  }
  if (segments.some((segment) => IGNORED_DIRS.has(segment))) {
    throw badRequest('Akses ke folder .git atau node_modules tidak diizinkan.');
  }
  const normalized = segments.join('/');
  if (normalized.length > 300) throw badRequest('file_path terlalu panjang (maksimal 300 karakter).');
  return normalized;
}

function resolveInsideProject(projectRoot, relativePath) {
  const normalized = normalizeRelativePath(relativePath);
  const root = path.resolve(projectRoot);
  const resolved = path.resolve(root, normalized);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw badRequest('Akses file di luar folder proyek ditolak.');
  }
  if (resolved === root) throw badRequest('file_path harus menunjuk ke sebuah file.');
  return { normalized, resolved };
}

function checksum(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function listProjectFiles(project) {
  const projectRoot = getProjectRoot(project);
  const files = [];

  async function walk(currentDir, prefix = '') {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= 300) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute, relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }

  await walk(projectRoot);
  return { project: project.slug, files, count: files.length };
}

export async function readProjectFile(project, relativePath) {
  const projectRoot = getProjectRoot(project);
  const { normalized, resolved } = resolveInsideProject(projectRoot, relativePath);
  const content = await fs.readFile(resolved, 'utf8');
  if (content.length > MAX_READ_CHARS) {
    throw badRequest(`File terlalu besar untuk dibaca sekaligus (maksimal ${MAX_READ_CHARS} karakter).`);
  }
  return { file_path: normalized, content, lines: content.split('\n').length };
}

export async function writeProjectFile(project, relativePath, content, { description = null } = {}) {
  if (typeof content !== 'string') throw badRequest('content wajib berupa string.');
  if (content.length > MAX_WRITE_CHARS) {
    throw badRequest(`Konten terlalu besar (maksimal ${MAX_WRITE_CHARS} karakter per file).`);
  }
  const projectRoot = getProjectRoot(project);
  const { normalized, resolved } = resolveInsideProject(projectRoot, relativePath);

  let action = 'created';
  try {
    await fs.access(resolved);
    action = 'updated';
  } catch {
    action = 'created';
  }

  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, content, 'utf8');

  await recordProjectFile({
    projectId: project.id,
    filePath: normalized,
    action,
    sizeBytes: Buffer.byteLength(content, 'utf8'),
    checksum: checksum(content),
  });

  return {
    ok: true,
    file_path: normalized,
    action,
    size_bytes: Buffer.byteLength(content, 'utf8'),
    description: description || undefined,
  };
}

export async function editProjectFile(project, relativePath, { oldText, newText, replaceAll = false }) {
  if (typeof oldText !== 'string' || oldText.length === 0) throw badRequest('old_text wajib diisi dan tidak boleh kosong.');
  if (typeof newText !== 'string') throw badRequest('new_text wajib berupa string.');
  if (oldText === newText) throw badRequest('old_text dan new_text tidak boleh sama.');
  if (typeof replaceAll !== 'boolean') throw badRequest('replace_all harus boolean.');

  const projectRoot = getProjectRoot(project);
  const { normalized, resolved } = resolveInsideProject(projectRoot, relativePath);
  const before = await fs.readFile(resolved, 'utf8');

  if (!before.includes(oldText)) {
    throw badRequest(`Teks yang ingin diedit tidak ditemukan di ${normalized}. Baca ulang file untuk memastikan isinya.`);
  }

  const occurrences = before.split(oldText).length - 1;
  const after = replaceAll ? before.split(oldText).join(newText) : before.replace(oldText, newText);
  if (after.length > MAX_WRITE_CHARS) throw badRequest('Hasil edit terlalu besar.');

  await fs.writeFile(resolved, after, 'utf8');
  await recordProjectFile({
    projectId: project.id,
    filePath: normalized,
    action: 'updated',
    sizeBytes: Buffer.byteLength(after, 'utf8'),
    checksum: checksum(after),
  });

  return {
    ok: true,
    file_path: normalized,
    replaced_occurrences: replaceAll ? occurrences : 1,
    size_bytes: Buffer.byteLength(after, 'utf8'),
  };
}

async function findTestFiles(projectRoot) {
  const found = [];

  async function walk(currentDir, prefix = '') {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      // Jangan pernah mengikuti symlink/junction di dalam folder proyek.
      if (entry.isSymbolicLink()) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(currentDir, entry.name);
      if (entry.isDirectory()) await walk(absolute, relative);
      else if (entry.isFile() && TEST_FILE_PATTERN.test(entry.name)) {
        found.push(relative);
        if (found.length > MAX_TEST_FILES) return;
      }
    }
  }

  await walk(projectRoot);
  return found;
}

function createSandboxEnv(tempDir) {
  // Hanya variabel aman yang diteruskan; kredensial (.env, API key) tidak pernah bocor ke kode proyek.
  // HOME/USERPROFILE/TEMP diarahkan ke folder sementara per-run agar tidak memakai profil pengguna.
  const env = {
    NODE_ENV: 'test',
    PATH: process.env.PATH ?? '',
    SYSTEMROOT: process.env.SYSTEMROOT ?? process.env.SystemRoot ?? '',
    TEMP: tempDir,
    TMP: tempDir,
    HOME: tempDir,
    USERPROFILE: tempDir,
    COMSPEC: process.env.COMSPEC ?? '',
    NO_COLOR: '1',
  };
  for (const key of Object.keys(env)) {
    if (!env[key]) delete env[key];
  }
  return env;
}

function parseTapSummary(output) {
  const readNumber = (label) => {
    const match = output.match(new RegExp(`^# ${label} (\\d+)\\s*$`, 'm'));
    return match ? Number(match[1]) : null;
  };
  return {
    tests: readNumber('tests'),
    passed: readNumber('pass'),
    failed: readNumber('fail'),
  };
}

export async function runProjectTests(project) {
  const projectRoot = getProjectRoot(project);
  const failedResult = (stderr, extra = {}) => ({
    passed: false,
    exitCode: null,
    tests: 0,
    passedCount: 0,
    failedCount: 0,
    durationMs: 0,
    testFiles: [],
    stdout: '',
    stderr,
    ...extra,
  });

  if (!config.sandbox.testExecutionEnabled) {
    return failedResult(
      'Eksekusi pengujian proyek dinonaktifkan oleh konfigurasi (SANDBOX_TEST_EXECUTION_ENABLED=false).',
    );
  }

  const testFiles = await findTestFiles(projectRoot);
  if (!testFiles.length) {
    return failedResult('Belum ada file pengujian (contoh: tests/project.test.js).');
  }
  if (testFiles.length > MAX_TEST_FILES) {
    return failedResult(`Terlalu banyak file pengujian (${testFiles.length}); maksimal ${MAX_TEST_FILES} file.`);
  }

  const timeoutMs = config.sandbox.commandTimeoutMs;
  const startedAt = Date.now();
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aiwd-tests-'));
  let run;
  try {
    // Daftar file eksplisit (bukan auto-discovery) agar hanya file test di folder proyek yang dijalankan.
    const args = ['--test', '--test-reporter=tap', ...testFiles.map((file) => `./${file}`)];
    run = await new Promise((resolve) => {
      execFile(
        process.execPath,
        args,
        {
          cwd: projectRoot,
          env: createSandboxEnv(tempRoot),
          timeout: timeoutMs,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
        },
        (error, out, err) => {
          resolve({
            stdout: stripAnsi(out),
            stderr: stripAnsi(err),
            exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
            timedOut: Boolean(error?.killed),
            spawnError: error && error.code === 'ENOENT' ? error.message : null,
          });
        },
      );
    });
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }

  const { stdout, stderr, exitCode, timedOut, spawnError } = run;
  const summary = parseTapSummary(stdout);
  const tests = summary.tests ?? 0;
  const passedCount = summary.passed ?? 0;
  const failedCount = summary.failed ?? 0;
  const passed = !spawnError && !timedOut && exitCode === 0 && tests > 0 && failedCount === 0;

  return {
    passed,
    exitCode,
    timedOut,
    tests,
    passedCount,
    failedCount,
    durationMs: Date.now() - startedAt,
    testFiles,
    stdout: truncate(stdout, 8000),
    stderr: truncate(spawnError ? `${spawnError}\n${stderr}` : stderr, 4000),
  };
}

export function summarizeToolOutput(name, result) {
  if (!result || typeof result !== 'object') return result;
  if (name === 'read_project_file' && typeof result.content === 'string') {
    return { file_path: result.file_path, lines: result.lines, content_preview: truncate(result.content, 600) };
  }
  return result;
}

export function summarizeToolInput(name, args = {}) {
  if (name === 'write_project_file') {
    return { file_path: args.file_path, content_length: String(args.content ?? '').length };
  }
  if (name === 'edit_project_file') {
    return {
      file_path: args.file_path,
      old_text_length: String(args.old_text ?? '').length,
      new_text_length: String(args.new_text ?? '').length,
      replace_all: Boolean(args.replace_all),
    };
  }
  return args;
}

/**
 * Membuat executor tool yang terikat pada satu proyek.
 * Setiap pemanggilan tool dicatat ke ai_activity_logs dan tidak pernah melempar error ke model
 * (error dikembalikan sebagai { error } agar agen bisa memperbaiki langkahnya).
 */
export function createProjectToolExecutor({ project, agent = 'developer_agent', extraHandlers = {} }) {
  const handlers = {
    list_project_files: () => listProjectFiles(project),
    read_project_file: (args) => readProjectFile(project, args.file_path),
    write_project_file: (args) => writeProjectFile(project, args.file_path, args.content, { description: args.description }),
    edit_project_file: (args) =>
      editProjectFile(project, args.file_path, {
        oldText: args.old_text,
        newText: args.new_text,
        replaceAll: args.replace_all ?? false,
      }),
    run_project_tests: () => runProjectTests(project),
    ...extraHandlers,
  };

  const testRuns = [];

  async function executeTool(name, rawArgs = {}) {
    const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
    const startedAt = Date.now();
    const handler = handlers[name];

    if (!handler) {
      const message = `Tool "${name}" tidak dikenal.`;
      await logActivity({
        projectId: project.id,
        clientId: project.client_id,
        agent,
        action: 'tool_call',
        toolName: name,
        status: 'failed',
        input: summarizeToolInput(name, args),
        output: { error: message },
        summary: message,
        durationMs: Date.now() - startedAt,
      });
      return { error: message };
    }

    try {
      const result = await handler(args);
      const durationMs = Date.now() - startedAt;
      if (name === 'run_project_tests') testRuns.push({ ...result, at: new Date().toISOString() });

      const status = result?.passed === false || result?.error ? 'warning' : 'success';
      let summary;
      if (name === 'run_project_tests') {
        summary = `Testing ${result.passed ? 'lulus' : 'gagal'}: ${result.passedCount}/${result.tests} lulus, ${result.failedCount} gagal.`;
      } else if (result?.error) {
        summary = truncate(result.error, 300);
      } else if (name === 'write_project_file') {
        summary = `File ${result.file_path} ${result.action === 'created' ? 'dibuat' : 'diperbarui'}.`;
      } else if (name === 'edit_project_file') {
        summary = `File ${result.file_path} diedit (${result.replaced_occurrences} penggantian).`;
      } else {
        summary = `Tool ${name} selesai.`;
      }

      await logActivity({
        projectId: project.id,
        clientId: project.client_id,
        agent,
        action: 'tool_call',
        toolName: name,
        status,
        input: summarizeToolInput(name, args),
        output: summarizeToolOutput(name, result),
        summary,
        durationMs,
      });
      return result;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const message = error?.message || 'Terjadi kesalahan saat menjalankan tool.';
      await logActivity({
        projectId: project.id,
        clientId: project.client_id,
        agent,
        action: 'tool_call',
        toolName: name,
        status: 'failed',
        input: summarizeToolInput(name, args),
        output: { error: message },
        summary: truncate(message, 300),
        durationMs,
      });
      return { error: message };
    }
  }

  executeTool.getTestRuns = () => [...testRuns];
  executeTool.getLastTestRun = () => (testRuns.length ? testRuns[testRuns.length - 1] : null);

  return executeTool;
}
