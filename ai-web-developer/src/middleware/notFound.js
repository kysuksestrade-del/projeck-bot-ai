export default function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: 404,
      message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`,
    },
  });
}
