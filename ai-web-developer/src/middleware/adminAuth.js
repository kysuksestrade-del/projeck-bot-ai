import crypto from 'node:crypto';
import config from '../config/env.js';

function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

export default function requireAdmin(req, res, next) {
  const headerKey = req.get('x-admin-key');
  const authorization = req.get('authorization') || '';
  const bearer = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';
  const token = headerKey || bearer;

  if (!token || !crypto.timingSafeEqual(digest(token), digest(config.adminApiKey))) {
    return res.status(401).json({
      success: false,
      error: {
        code: 401,
        message: 'Akses admin diperlukan. Sertakan header x-admin-key yang valid.',
      },
    });
  }

  return next();
}
