import config from '../config/env.js';
import { getDashboardOverview } from '../services/dashboardService.js';
import { getSchedulerStatus } from '../services/schedulerService.js';
import { isAiEnabled } from '../services/openaiService.js';
import { isWhatsAppConfigured, getWhatsAppTransportStatus } from '../services/whatsappService.js';
import { getOperatingHoursStatus } from '../services/operatingHoursService.js';

export async function overview(req, res) {
  const data = await getDashboardOverview();
  const whatsapp = getWhatsAppTransportStatus();
  res.json({
    success: true,
    data: {
      ...data,
      system: {
        app_name: config.appName,
        environment: config.env,
        ai_mode: isAiEnabled() ? 'openai' : 'local',
        ai_model: isAiEnabled() ? config.openai.model : null,
        whatsapp_configured: isWhatsAppConfigured(),
        whatsapp_dry_run: whatsapp.dry_run,
        whatsapp_transport: whatsapp.active_transport,
        whatsapp_web_enabled: whatsapp.web.enabled,
        whatsapp_web_connected: whatsapp.web.connected,
        bot_operating_hours: getOperatingHoursStatus(),
        projects_dir: config.projectsDir,
        auto_build_from_chat: config.chat.autoBuildFromChat,
        github_enabled: config.github.enabled,
        github_auto_push: config.github.autoPush,
        scheduler: getSchedulerStatus(),
      },
    },
  });
}
