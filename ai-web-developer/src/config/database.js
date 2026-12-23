import mysql from 'mysql2/promise';
import config from './env.js';

const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.name,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  queueLimit: 0,
  connectTimeout: 5000,
  charset: 'utf8mb4',
  timezone: 'Z',
  namedPlaceholders: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

// Pastikan CURRENT_TIMESTAMP dan perhitungan jadwal selalu memakai UTC.
pool.pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

/**
 * Menjalankan query dengan prepared statement dan mengembalikan baris hasil.
 */
export async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

/**
 * Menjalankan beberapa operasi dalam satu transaksi.
 */
export async function withTransaction(callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Mengukur latency koneksi database dengan query ringan.
 */
export async function pingDatabase() {
  const startedAt = process.hrtime.bigint();
  await pool.query('SELECT 1');
  return Number((Number(process.hrtime.bigint() - startedAt) / 1e6).toFixed(2));
}

/**
 * Menguji koneksi MySQL dan melempar error yang mudah dibaca jika gagal.
 */
export async function testDatabaseConnection() {
  try {
    return await pingDatabase();
  } catch (error) {
    throw new Error(
      `Gagal terhubung ke MySQL (${config.db.user}@${config.db.host}:${config.db.port}/${config.db.name}): ${error.message}`,
      { cause: error },
    );
  }
}

export async function closeDatabase() {
  await pool.end();
}

export default pool;
