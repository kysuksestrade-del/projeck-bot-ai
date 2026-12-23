import { query } from '../config/database.js';
import { parseJson } from '../utils/helpers.js';

function normalizeActivity(row) {
  return { ...row, input: parseJson(row.input, null), output: parseJson(row.output, null) };
}

async function scalar(sql, params = []) {
  const rows = await query(sql, params);
  return Number(Object.values(rows[0] ?? {})[0] ?? 0);
}

export async function getDashboardOverview() {
  const [
    totalClients,
    activeClients,
    totalProjects,
    activeProjects,
    completedProjects,
    newRequests,
    unresolvedIssues,
    failedMaintenance,
    activeMaintenanceTasks,
    upcomingMaintenance,
    recentActivities,
    recentProjects,
    statusBreakdownRows,
    recentRequests,
    recentReports,
  ] = await Promise.all([
    scalar('SELECT COUNT(*) AS total FROM clients'),
    scalar("SELECT COUNT(*) AS total FROM clients WHERE status = 'active'"),
    scalar('SELECT COUNT(*) AS total FROM projects'),
    scalar("SELECT COUNT(*) AS total FROM projects WHERE status IN ('planning', 'in_progress', 'testing', 'review')"),
    scalar("SELECT COUNT(*) AS total FROM projects WHERE status IN ('completed', 'maintenance')"),
    scalar("SELECT COUNT(*) AS total FROM project_requests WHERE status = 'new'"),
    scalar("SELECT COUNT(*) AS total FROM project_requests WHERE category = 'bug' AND status NOT IN ('completed', 'rejected')"),
    scalar("SELECT COUNT(*) AS total FROM maintenance_tasks WHERE is_active = 1 AND last_status = 'failed'"),
    scalar('SELECT COUNT(*) AS total FROM maintenance_tasks WHERE is_active = 1'),
    query(
      `SELECT t.id, t.title, t.task_type, t.frequency, t.next_run_at, t.last_run_at, t.last_status,
              p.name AS project_name, p.slug AS project_slug
       FROM maintenance_tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.is_active = 1 AND t.next_run_at IS NOT NULL
       ORDER BY t.next_run_at ASC LIMIT 6`,
    ),
    query(
      `SELECT a.*, p.name AS project_name, c.name AS client_name
       FROM ai_activity_logs a
       LEFT JOIN projects p ON p.id = a.project_id
       LEFT JOIN clients c ON c.id = a.client_id
       ORDER BY a.id DESC LIMIT 10`,
    ).then((rows) => rows.map(normalizeActivity)),
    query(
      `SELECT p.id, p.name, p.slug, p.status, p.priority, p.deployment_status, p.staging_url, p.live_url, p.updated_at,
              c.name AS client_name, c.business_name
       FROM projects p JOIN clients c ON c.id = p.client_id
       ORDER BY p.updated_at DESC, p.id DESC LIMIT 6`,
    ),
    query('SELECT status, COUNT(*) AS total FROM projects GROUP BY status ORDER BY total DESC'),
    query(
      `SELECT r.id, r.title, r.category, r.status, r.priority, r.created_at, c.name AS client_name
       FROM project_requests r JOIN clients c ON c.id = r.client_id
       ORDER BY r.id DESC LIMIT 6`,
    ),
    query(
      `SELECT r.id, r.project_id, r.report_type, r.title, r.status, r.created_at, p.name AS project_name
       FROM project_reports r JOIN projects p ON p.id = r.project_id
       ORDER BY r.id DESC LIMIT 5`,
    ),
  ]);

  return {
    stats: {
      total_clients: totalClients,
      active_clients: activeClients,
      total_projects: totalProjects,
      active_projects: activeProjects,
      completed_projects: completedProjects,
      new_requests: newRequests,
      unresolved_issues: unresolvedIssues,
      failed_maintenance_tasks: failedMaintenance,
      active_maintenance_tasks: activeMaintenanceTasks,
    },
    upcoming_maintenance: upcomingMaintenance,
    recent_activities: recentActivities,
    recent_projects: recentProjects,
    project_status_breakdown: statusBreakdownRows.map((row) => ({ status: row.status, total: Number(row.total) })),
    recent_requests: recentRequests,
    recent_reports: recentReports,
  };
}
