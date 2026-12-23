import config from '../config/env.js';
import {
  formatClockDisplay,
  getTimezoneLabel,
  getZonedTimeParts,
  isWithinOperatingHours,
  parseClockToMinutes,
} from '../utils/operatingHours.js';

/**
 * Status jam operasional bot berdasarkan konfigurasi BOT_* di .env.
 * Di luar jam operasional, bot tidak membalas otomatis dan tidak memulai pembangunan proyek dari chat.
 */
export function getOperatingHoursStatus(now = new Date(), scheduleOverride = null) {
  const base = config.bot.operatingHours;
  const schedule = scheduleOverride ? { ...base, ...scheduleOverride } : base;
  const timezone = config.bot.timezone;
  const timezoneLabel = getTimezoneLabel(timezone);
  const zoned = getZonedTimeParts(now, timezone);
  const startMinutes = parseClockToMinutes(schedule.start) ?? 480;
  const endMinutes = parseClockToMinutes(schedule.end) ?? 1440;
  const enabled = Boolean(schedule.enabled);
  const isOpen = isWithinOperatingHours(now, {
    enabled,
    start: schedule.start,
    end: schedule.end,
    timezone,
  });

  const windowLabel = enabled
    ? `${formatClockDisplay(startMinutes)}–${formatClockDisplay(endMinutes)} ${timezoneLabel}`
    : `24 jam ${timezoneLabel}`;

  return {
    enabled,
    timezone,
    timezone_label: timezoneLabel,
    start: schedule.start,
    end: schedule.end,
    label: windowLabel,
    is_open: isOpen,
    status_text: !enabled ? 'Aktif 24 jam' : isOpen ? 'Dalam jam operasional' : 'Di luar jam operasional',
    current_time: zoned.time.replace(':', '.'),
    current_day: zoned.weekday,
  };
}

export function isBotOperationalNow(now = new Date()) {
  return getOperatingHoursStatus(now).is_open;
}
