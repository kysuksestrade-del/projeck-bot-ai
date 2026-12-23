/**
 * Utilitas jam operasional bot (tanpa ketergantungan config/database agar mudah diuji).
 * Format jam memakai "HH:MM" 24 jam; nilai "24:00" hanya valid untuk jam selesai.
 */

export function parseClockToMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59) return null;
  if (hours === 24 && minutes === 0) return 1440;
  if (hours > 23) return null;
  return hours * 60 + minutes;
}

export function normalizeClock(value, { allowEndOfDay = false } = {}) {
  const total = parseClockToMinutes(value);
  if (total === null) return null;
  if (total === 1440 && !allowEndOfDay) return null;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

const TIMEZONE_LABELS = Object.freeze({
  'Asia/Jakarta': 'WIB',
  'Asia/Pontianak': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
});

export function getTimezoneLabel(timeZone) {
  return TIMEZONE_LABELS[timeZone] || timeZone || 'WIB';
}

/** Mengembalikan jam & menit lokal (24 jam) pada zona waktu tertentu. */
export function getZonedTimeParts(date = new Date(), timeZone = 'Asia/Jakarta') {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const minute = Number(parts.minute);
  return {
    hour,
    minute,
    minutes: hour * 60 + minute,
    weekday: parts.weekday || '',
    year: parts.year || '',
    month: parts.month || '',
    day: parts.day || '',
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/** Format "08.00" / "24.00" untuk tampilan label jam operasional. */
export function formatClockDisplay(totalMinutes) {
  const total = Math.max(0, Math.min(1440, Number(totalMinutes) || 0));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}.${String(minutes).padStart(2, '0')}`;
}

/**
 * Menentukan apakah waktu `date` berada dalam jadwal operasional.
 * Mendukung jadwal melewati tengah malam (mis. 22:00–06:00) dan 24:00 sebagai akhir hari.
 */
export function isWithinOperatingHours(date = new Date(), schedule = {}) {
  const enabled = schedule.enabled !== false;
  if (!enabled) return true;

  const start = parseClockToMinutes(schedule.start ?? '20:00');
  const end = parseClockToMinutes(schedule.end ?? '24:00');
  if (start === null || end === null) return true;
  if (start === end) return true; // 00:00–00:00 atau 24 jam dianggap aktif penuh

  const timeZone = isValidTimeZone(schedule.timezone) ? schedule.timezone : 'Asia/Jakarta';
  const { minutes: current } = getZonedTimeParts(date, timeZone);

  if (start < end) return current >= start && current < end;
  // Jadwal melewati tengah malam, contoh 22:00–06:00.
  return current >= start || current < end;
}

export function getTimeGreeting(hour) {
  const value = Number(hour);
  if (value >= 4 && value < 11) return 'Selamat pagi';
  if (value >= 11 && value < 15) return 'Selamat siang';
  if (value >= 15 && value < 18) return 'Selamat sore';
  return 'Selamat malam';
}
