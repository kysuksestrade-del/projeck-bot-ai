import path from 'node:path';
import config from '../config/env.js';
import { badRequest } from './errors.js';

export function getProjectsRoot() {
  return path.resolve(config.projectsDir);
}

/**
 * Menentukan folder absolut proyek berdasarkan slug.
 * Sengaja tidak memakai kolom `project_path` lama (yang relatif terhadap root aplikasi)
 * agar proyek tetap valid meskipun lokasi folder proyek dipindah (mis. ke Documents).
 */
export function getProjectAbsolutePath(project) {
  const root = getProjectsRoot();
  const slug = typeof project?.slug === 'string' ? project.slug.trim() : '';
  if (!slug || slug === '.' || slug === '..' || slug.includes('/') || slug.includes('\\') || slug.includes('\0')) {
    throw badRequest('Slug proyek tidak valid.');
  }
  const resolved = path.resolve(root, slug);
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) {
    throw badRequest('Path proyek tidak valid (di luar folder proyek).');
  }
  return resolved;
}
