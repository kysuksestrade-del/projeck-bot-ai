export class AppError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}

export function badRequest(message, details) {
  return new AppError(400, message, details);
}

export function notFound(resource = 'Data') {
  return new AppError(404, `${resource} tidak ditemukan.`);
}

export function conflict(message) {
  return new AppError(409, message);
}
