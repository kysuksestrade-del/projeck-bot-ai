-- ============================================================
-- AI WEB DEVELOPER AGENT - DATABASE SCHEMA (MySQL 8+)
-- Jalankan lewat: npm run db:setup
-- ============================================================

CREATE TABLE IF NOT EXISTS clients (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wa_phone VARCHAR(30) NOT NULL,
  name VARCHAR(120) NULL,
  business_name VARCHAR(160) NULL,
  email VARCHAR(190) NULL,
  notes TEXT NULL,
  status ENUM('active', 'inactive', 'blocked') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_clients_wa_phone (wa_phone),
  KEY idx_clients_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  client_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('whatsapp', 'dashboard', 'system') NOT NULL DEFAULT 'whatsapp',
  subject VARCHAR(200) NULL,
  status ENUM('open', 'pending', 'closed') NOT NULL DEFAULT 'open',
  last_message_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_conversations_client (client_id),
  KEY idx_conversations_status (status),
  CONSTRAINT fk_conversations_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  direction ENUM('inbound', 'outbound') NOT NULL,
  sender_type ENUM('client', 'ai', 'admin', 'system') NOT NULL DEFAULT 'client',
  message_type ENUM('text', 'image', 'document', 'audio', 'video', 'location', 'interactive', 'template', 'system') NOT NULL DEFAULT 'text',
  content TEXT NOT NULL,
  wa_message_id VARCHAR(190) NULL,
  status ENUM('received', 'queued', 'sent', 'delivered', 'read', 'failed') NOT NULL DEFAULT 'received',
  metadata JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_messages_wa_id (wa_message_id),
  KEY idx_messages_conversation (conversation_id),
  KEY idx_messages_client (client_id),
  KEY idx_messages_created (created_at),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_messages_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS projects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  client_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  slug VARCHAR(180) NOT NULL,
  description TEXT NULL,
  requirements TEXT NULL,
  status ENUM('draft', 'planning', 'in_progress', 'testing', 'review', 'completed', 'maintenance', 'on_hold', 'cancelled') NOT NULL DEFAULT 'draft',
  priority ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
  tech_stack JSON NULL,
  project_path VARCHAR(255) NULL,
  repo_url VARCHAR(255) NULL,
  repo_name VARCHAR(160) NULL,
  live_url VARCHAR(255) NULL,
  staging_url VARCHAR(255) NULL,
  deployment_status ENUM('not_ready', 'ready', 'awaiting_approval', 'approved', 'deployed') NOT NULL DEFAULT 'not_ready',
  deployment_approved_at DATETIME NULL,
  deployment_approved_by VARCHAR(120) NULL,
  price DECIMAL(12, 2) NULL,
  deadline DATE NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_projects_slug (slug),
  KEY idx_projects_client (client_id),
  KEY idx_projects_status (status),
  CONSTRAINT fk_projects_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  client_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NULL,
  conversation_id BIGINT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  request_text TEXT NOT NULL,
  category ENUM('new_project', 'feature', 'bug', 'maintenance', 'question', 'other') NOT NULL DEFAULT 'other',
  status ENUM('new', 'reviewed', 'approved', 'in_progress', 'completed', 'rejected') NOT NULL DEFAULT 'new',
  priority ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
  source ENUM('whatsapp', 'dashboard', 'website') NOT NULL DEFAULT 'whatsapp',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_requests_client (client_id),
  KEY idx_requests_project (project_id),
  KEY idx_requests_conversation (conversation_id),
  KEY idx_requests_status (status),
  KEY idx_requests_category (category),
  CONSTRAINT fk_requests_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_requests_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_requests_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  file_type ENUM('file', 'directory') NOT NULL DEFAULT 'file',
  language VARCHAR(50) NULL,
  size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  checksum VARCHAR(64) NULL,
  last_action ENUM('created', 'updated', 'deleted') NOT NULL DEFAULT 'created',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_project_files_path (project_id, file_path),
  CONSTRAINT fk_project_files_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS maintenance_tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  task_type ENUM('health_check', 'error_check', 'database_check', 'api_check', 'performance_check', 'bug_fix', 'backup', 'full_check') NOT NULL DEFAULT 'full_check',
  frequency ENUM('hourly', 'daily', 'weekly', 'monthly', 'manual') NOT NULL DEFAULT 'daily',
  next_run_at DATETIME NULL,
  last_run_at DATETIME NULL,
  last_status ENUM('success', 'failed', 'warning', 'running') NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  config JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tasks_project (project_id),
  KEY idx_tasks_due (is_active, next_run_at),
  CONSTRAINT fk_tasks_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS maintenance_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  status ENUM('running', 'success', 'failed', 'warning') NOT NULL DEFAULT 'running',
  check_type VARCHAR(50) NULL,
  summary VARCHAR(500) NULL,
  details JSON NULL,
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_maintenance_logs_task (task_id),
  KEY idx_maintenance_logs_project (project_id),
  KEY idx_maintenance_logs_status (status),
  CONSTRAINT fk_maintenance_logs_task FOREIGN KEY (task_id) REFERENCES maintenance_tasks (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_maintenance_logs_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  report_type ENUM('project', 'bug_fix', 'maintenance', 'deployment') NOT NULL DEFAULT 'project',
  title VARCHAR(200) NOT NULL,
  summary TEXT NULL,
  content LONGTEXT NULL,
  status ENUM('draft', 'final') NOT NULL DEFAULT 'final',
  metadata JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_reports_project (project_id),
  KEY idx_reports_type (report_type),
  CONSTRAINT fk_reports_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_activity_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NULL,
  client_id BIGINT UNSIGNED NULL,
  conversation_id BIGINT UNSIGNED NULL,
  agent VARCHAR(60) NOT NULL DEFAULT 'system',
  action VARCHAR(100) NOT NULL,
  tool_name VARCHAR(100) NULL,
  status ENUM('success', 'failed', 'info', 'warning') NOT NULL DEFAULT 'info',
  input JSON NULL,
  output JSON NULL,
  summary VARCHAR(500) NULL,
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_activity_project (project_id),
  KEY idx_activity_client (client_id),
  KEY idx_activity_conversation (conversation_id),
  KEY idx_activity_agent (agent),
  KEY idx_activity_created (created_at),
  CONSTRAINT fk_activity_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_activity_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_activity_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
