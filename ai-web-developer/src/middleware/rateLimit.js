import { rateLimit } from 'express-rate-limit';
import config from '../config/env.js';

function passthrough(req, res, next) {
  next();
}

export function createRateLimiter({ windowMs, limit, message, skipSuccessfulRequests = false }) {
  const limiter = rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: { code: 429, message },
      });
    },
  });
  return limiter;
}

export const apiLimiter = config.rateLimit.enabled
  ? createRateLimiter({
      windowMs: config.rateLimit.api.windowMs,
      limit: config.rateLimit.api.limit,
      message: 'Terlalu banyak permintaan ke API. Coba lagi beberapa saat lagi.',
    })
  : passthrough;

export const adminAuthLimiter = config.rateLimit.enabled
  ? createRateLimiter({
      windowMs: config.rateLimit.adminAuth.windowMs,
      limit: config.rateLimit.adminAuth.limit,
      skipSuccessfulRequests: true,
      message: 'Terlalu banyak percobaan akses admin yang gagal. Coba lagi nanti.',
    })
  : passthrough;

export const contactLimiter = config.rateLimit.enabled
  ? createRateLimiter({
      windowMs: config.rateLimit.contact.windowMs,
      limit: config.rateLimit.contact.limit,
      message: 'Terlalu banyak pesan formulir kontak dari alamat ini. Coba lagi nanti.',
    })
  : passthrough;

export const webhookLimiter = config.rateLimit.enabled
  ? createRateLimiter({
      windowMs: config.rateLimit.webhook.windowMs,
      limit: config.rateLimit.webhook.limit,
      message: 'Terlalu banyak permintaan webhook. Coba lagi nanti.',
    })
  : passthrough;
