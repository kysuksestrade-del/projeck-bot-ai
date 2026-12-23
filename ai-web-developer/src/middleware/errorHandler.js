// Express mengenali error handler dari jumlah parameter (err, req, res, next).
// eslint-disable-next-line no-unused-vars
export default function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let status = Number.isInteger(error.status) ? error.status : 500;
  let message = status >= 500 ? 'Terjadi kesalahan pada server.' : error.message;
  let details = error.details;

  if (error.type === 'entity.parse.failed') {
    status = 400;
    message = 'Format JSON tidak valid.';
  } else if (error.type === 'entity.too.large') {
    status = 413;
    message = 'Ukuran payload terlalu besar.';
  } else if (error.code === 'ER_DUP_ENTRY') {
    status = 409;
    message = 'Data dengan nilai unik tersebut sudah ada.';
  } else if (error.code === 'ER_NO_REFERENCED_ROW_2') {
    status = 400;
    message = 'Data referensi (foreign key) tidak ditemukan.';
  } else if (error.code === 'ER_ROW_IS_REFERENCED_2') {
    status = 409;
    message = 'Data masih dipakai oleh data lain sehingga tidak dapat dihapus.';
  } else if (error.code === 'ER_DATA_TOO_LONG' || error.code === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD') {
    status = 400;
    message = 'Nilai yang dikirim tidak sesuai format kolom database.';
  }

  if (status < 400 || status > 599) {
    status = 500;
    message = 'Terjadi kesalahan pada server.';
  }

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, error);
  }

  const body = {
    success: false,
    error: {
      code: status,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };

  return res.status(status).json(body);
}
