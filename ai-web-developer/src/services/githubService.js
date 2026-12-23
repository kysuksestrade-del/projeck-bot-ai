import fs from 'node:fs/promises';
import path from 'node:path';
import axios from 'axios';
import config from '../config/env.js';
import { AppError, badRequest } from '../utils/errors.js';
import { truncate } from '../utils/helpers.js';
import { getProjectAbsolutePath, getProjectById, updateProject } from './projectService.js';
import { logActivity } from './activityLogService.js';

const SKIPPED_DIRS = new Set(['node_modules', '.git', 'data', 'backups', 'coverage', '.cache']);
const MAX_FILE_BYTES = 1024 * 1024;

function sanitizeRepoName(value) {
  const name = String(value ?? '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  if (!name) throw badRequest('Nama repository GitHub tidak valid.');
  return name;
}

function githubErrorMessage(error) {
  return error?.response?.data?.message || error?.message || 'Kesalahan tidak diketahui.';
}

function createGitHubClient() {
  if (!config.github.token) {
    throw badRequest('GITHUB_TOKEN belum dikonfigurasi di .env. Publish ke GitHub tidak dapat dilakukan.');
  }
  return axios.create({
    baseURL: 'https://api.github.com',
    timeout: 30000,
    headers: {
      Authorization: `Bearer ${config.github.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ai-web-developer-agent',
    },
  });
}

async function collectProjectFiles(projectDir) {
  const files = [];

  async function walk(currentDir, prefix = '') {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      if (entry.name === '.env' || (entry.name.startsWith('.env.') && entry.name !== '.env.example')) continue;
      if (entry.name.endsWith('.log')) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute, relative);
      } else if (entry.isFile()) {
        const stat = await fs.stat(absolute);
        if (stat.size > MAX_FILE_BYTES) continue;
        const buffer = await fs.readFile(absolute);
        files.push({ path: relative, content: buffer.toString('base64') });
      }
    }
  }

  await walk(projectDir);
  return files;
}

async function ensureRepository(gh, owner, repoName, { privateRepo, description }) {
  try {
    const existing = await gh.get(`/repos/${owner}/${repoName}`);
    return { repo: existing.data, created: false };
  } catch (error) {
    if (error.response?.status !== 404) throw error;
  }

  const me = await gh.get('/user');
  const login = me.data.login;
  const isOrg = owner.toLowerCase() !== String(login).toLowerCase();
  const created = await gh.post(isOrg ? `/orgs/${owner}/repos` : '/user/repos', {
    name: repoName,
    description: truncate(description || 'Proyek dari AI Web Developer Agent', 250),
    private: Boolean(privateRepo),
    auto_init: false,
  });
  return { repo: created.data, created: true };
}

/**
 * Mempublikasikan seluruh file proyek ke repository GitHub dalam satu commit.
 * File sensitif (.env), data runtime, node_modules, dan .git tidak pernah diunggah.
 */
export async function pushProjectToGitHub(projectId, options = {}) {
  const project = await getProjectById(projectId);
  const startedAt = Date.now();
  const gh = createGitHubClient();
  const owner = config.github.owner || String((await gh.get('/user')).data.login);
  const repoName = sanitizeRepoName(options.repo_name || project.repo_name || project.slug);
  const privateRepo = options.private === undefined ? config.github.defaultPrivate : Boolean(options.private);
  const branch = String(options.branch || config.github.defaultBranch || 'main').trim();

  try {
    const projectDir = getProjectAbsolutePath(project);
    const files = await collectProjectFiles(projectDir);
    if (!files.length) throw badRequest('Folder proyek masih kosong; tidak ada file untuk dipublikasikan.');

    const { created } = await ensureRepository(gh, owner, repoName, {
      privateRepo,
      description: project.description || project.name,
    });

    let headSha = null;
    let baseTreeSha = null;
    try {
      const ref = await gh.get(`/repos/${owner}/${repoName}/git/ref/heads/${branch}`);
      headSha = ref.data.object.sha;
      const commit = await gh.get(`/repos/${owner}/${repoName}/git/commits/${headSha}`);
      baseTreeSha = commit.data.tree.sha;
    } catch (error) {
      if (error.response?.status !== 404) throw error;
    }

    const tree = await gh.post(`/repos/${owner}/${repoName}/git/trees`, {
      tree: files.map((file) => ({ path: file.path, mode: '100644', type: 'blob', content: file.content })),
      ...(baseTreeSha ? { base_tree: baseTreeSha } : {}),
    });

    const commitMessage = String(options.message || `Update proyek ${project.name} dari AI Web Developer Agent`).slice(0, 200);
    const commit = await gh.post(`/repos/${owner}/${repoName}/git/commits`, {
      message: commitMessage,
      tree: tree.data.sha,
      parents: headSha ? [headSha] : [],
    });

    if (headSha) {
      await gh.patch(`/repos/${owner}/${repoName}/git/refs/heads/${branch}`, { sha: commit.data.sha, force: false });
    } else {
      await gh.post(`/repos/${owner}/${repoName}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.data.sha });
    }

    const repoUrl = `https://github.com/${owner}/${repoName}`;
    const updated = await updateProject(project.id, { repo_url: repoUrl, repo_name: repoName });

    await logActivity({
      projectId: project.id,
      clientId: project.client_id,
      agent: 'github',
      action: 'publish_repository',
      status: 'success',
      input: { owner, repo: repoName, branch, private: privateRepo, created },
      output: { repo_url: repoUrl, commit_sha: commit.data.sha, files_committed: files.length },
      summary: `${files.length} file dipublikasikan ke ${repoUrl} (branch ${branch}).`,
      durationMs: Date.now() - startedAt,
    });

    return {
      project: updated,
      repo_url: repoUrl,
      repo_name: repoName,
      branch,
      commit_sha: commit.data.sha,
      files_committed: files.length,
      repository_created: created,
    };
  } catch (error) {
    const message = githubErrorMessage(error);
    await logActivity({
      projectId: project.id,
      clientId: project.client_id,
      agent: 'github',
      action: 'publish_repository',
      status: 'failed',
      input: { owner, repo: repoName, branch },
      output: { error: message },
      summary: truncate(`Publish GitHub gagal: ${message}`, 300),
      durationMs: Date.now() - startedAt,
    });
    if (error instanceof AppError) throw error;
    throw new AppError(502, `GitHub API gagal: ${message}`);
  }
}
