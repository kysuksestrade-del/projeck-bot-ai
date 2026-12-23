import config from '../config/env.js';
import { closeDatabase, testDatabaseConnection } from '../config/database.js';

async function main() {
  try {
    const latencyMs = await testDatabaseConnection();
    console.log(
      `[database] Koneksi berhasil: ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.name} (${latencyMs} ms).`,
    );
  } catch (error) {
    console.error(`[database] ${error.message}`);
    process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
}

await main();
