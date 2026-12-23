import config from '../config/env.js';
import { logActivity } from './activityLogService.js';
import { getDueTasks, runTask } from './maintenanceService.js';

let timer = null;
let isTicking = false;
let lastTickAt = null;
let lastRunCount = 0;
let lastError = null;

export async function runDueMaintenanceTasks() {
  if (isTicking) return { skipped: true, executed: 0, results: [] };
  isTicking = true;
  const results = [];

  try {
    const dueTasks = await getDueTasks(new Date());
    for (const task of dueTasks) {
      try {
        const result = await runTask(task.id, { trigger: 'scheduler' });
        results.push({ task_id: task.id, title: task.title, status: result.status, log_id: result.log?.id ?? null });
      } catch (error) {
        console.error(`[scheduler] Tugas #${task.id} gagal dijalankan: ${error.message}`);
        results.push({ task_id: task.id, title: task.title, status: 'failed', error: error.message });
        await logActivity({
          projectId: task.project_id,
          agent: 'scheduler',
          action: 'run_due_task',
          status: 'failed',
          input: { task_id: task.id },
          output: { error: error.message },
          summary: `Scheduler gagal menjalankan tugas #${task.id}: ${error.message}`.slice(0, 300),
        });
      }
    }
    lastTickAt = new Date().toISOString();
    lastRunCount = results.length;
    lastError = null;
    return { skipped: false, executed: results.length, results };
  } catch (error) {
    lastTickAt = new Date().toISOString();
    lastError = error.message;
    throw error;
  } finally {
    isTicking = false;
  }
}

export function startScheduler() {
  if (!config.scheduler.enabled) {
    console.log('[scheduler] Dinonaktifkan melalui SCHEDULER_ENABLED=false.');
    return null;
  }
  if (timer) return timer;

  runDueMaintenanceTasks().catch((error) => {
    console.error(`[scheduler] Tick awal gagal: ${error.message}`);
  });

  timer = setInterval(() => {
    runDueMaintenanceTasks().catch((error) => {
      console.error(`[scheduler] Tick gagal: ${error.message}`);
    });
  }, config.scheduler.intervalMs);
  timer.unref?.();

  console.log(`[scheduler] Aktif; memeriksa tugas maintenance setiap ${config.scheduler.intervalMs} ms.`);
  return timer;
}

export function stopScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
    console.log('[scheduler] Dihentikan.');
  }
}

export function getSchedulerStatus() {
  return {
    enabled: config.scheduler.enabled,
    running: Boolean(timer),
    interval_ms: config.scheduler.intervalMs,
    ticking: isTicking,
    last_tick_at: lastTickAt,
    last_run_count: lastRunCount,
    last_error: lastError,
  };
}
