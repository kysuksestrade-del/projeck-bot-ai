import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import config from '../config/env.js';

function quoteIdentifier(name) {
  return `\`${String(name).replace(/`/g, '``')}\``;
}

async function main() {
  // db:setup butuh hak DDL (CREATE/ALTER). Jika DB_USER runtime dibatasi DML saja,
  // isi DB_ADMIN_USER/DB_ADMIN_PASSWORD (mis. root) khusus untuk perintah ini.
  const adminUser = config.db.adminUser || config.db.user;
  const adminPassword = config.db.adminUser ? config.db.adminPassword : config.db.password;
  const connectionOptions = {
    host: config.db.host,
    port: config.db.port,
    user: adminUser,
    password: adminPassword,
    charset: 'utf8mb4',
    timezone: 'Z',
  };

  const rootConnection = await mysql.createConnection(connectionOptions);
  try {
    await rootConnection.query(
      `CREATE DATABASE IF NOT EXISTS ${quoteIdentifier(config.db.name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    console.log(`[db:setup] Database "${config.db.name}" siap.`);
  } finally {
    await rootConnection.end();
  }

  const schemaPath = path.join(config.rootDir, 'database', 'schema.sql');
  const schemaSql = await fs.readFile(schemaPath, 'utf8');

  const dbConnection = await mysql.createConnection({
    ...connectionOptions,
    database: config.db.name,
    multipleStatements: true,
  });

  try {
    await dbConnection.query(schemaSql);

    // Migrasi idempoten untuk database yang dibuat dari versi schema lebih lama.
    const [sourceColumns] = await dbConnection.query(
      `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'project_requests' AND COLUMN_NAME = 'source'`,
      [config.db.name],
    );
    if (sourceColumns.length && !String(sourceColumns[0].COLUMN_TYPE).includes("'website'")) {
      await dbConnection.query(
        "ALTER TABLE project_requests MODIFY COLUMN source ENUM('whatsapp', 'dashboard', 'website') NOT NULL DEFAULT 'whatsapp'",
      );
      console.log('[db:setup] Kolom project_requests.source diperbarui (menambah nilai "website").');
    }

    const [tables] = await dbConnection.query(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
      [config.db.name],
    );
    const [constraints] = await dbConnection.query(
      `SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
      [config.db.name],
    );
    console.log(`[db:setup] ${tables.length} tabel siap: ${tables.map((row) => row.TABLE_NAME).join(', ')}`);
    console.log(`[db:setup] ${constraints[0].total} relasi foreign key aktif.`);
  } finally {
    await dbConnection.end();
  }
}

main().catch((error) => {
  const hint =
    error.errno === 1044 || error.errno === 1142
      ? ' (user DB_USER tidak punya hak admin; jalankan dengan DB_ADMIN_USER=root DB_ADMIN_PASSWORD=... atau user berhak DDL)'
      : '';
  console.error(`[db:setup] Gagal: ${error.message}${hint}`);
  process.exitCode = 1;
});
