import { Router } from 'express';
import { overview } from '../controllers/dashboardController.js';
import * as clientController from '../controllers/clientController.js';
import * as conversationController from '../controllers/conversationController.js';
import * as projectController from '../controllers/projectController.js';
import * as projectRequestController from '../controllers/projectRequestController.js';
import * as maintenanceController from '../controllers/maintenanceController.js';
import * as activityController from '../controllers/activityController.js';

const router = Router();

// Dashboard
router.get('/dashboard/overview', overview);

// Clients
router.get('/clients', clientController.list);
router.post('/clients', clientController.create);
router.get('/clients/:id', clientController.detail);
router.put('/clients/:id', clientController.update);
router.patch('/clients/:id', clientController.update);
router.delete('/clients/:id', clientController.remove);
router.get('/clients/:id/projects', clientController.projects);

// Percakapan & pesan
router.get('/conversations', conversationController.list);
router.post('/conversations', conversationController.create);
router.get('/conversations/:id', conversationController.detail);
router.put('/conversations/:id', conversationController.update);
router.patch('/conversations/:id', conversationController.update);
router.delete('/conversations/:id', conversationController.remove);
router.get('/conversations/:id/messages', conversationController.messages);
router.post('/conversations/:id/messages', conversationController.sendMessage);
router.get('/messages', conversationController.allMessages);

// Proyek
router.get('/projects', projectController.list);
router.post('/projects', projectController.create);
router.get('/projects/:id', projectController.detail);
router.put('/projects/:id', projectController.update);
router.patch('/projects/:id', projectController.update);
router.delete('/projects/:id', projectController.remove);
router.post('/projects/:id/build', projectController.build);
router.get('/projects/:id/files', projectController.listFiles);
router.put('/projects/:id/files', projectController.saveFile);
router.get('/projects/:id/files/content', projectController.readFile);
router.post('/projects/:id/files/ensure', projectController.ensureFiles);
router.post('/projects/:id/fix', projectController.fix);
router.post('/projects/:id/deployment/prepare', projectController.prepareDeployment);
router.post('/projects/:id/deployment/request-approval', projectController.requestApproval);
router.post('/projects/:id/deployment/approve', projectController.approve);
router.post('/projects/:id/deployment/complete', projectController.markLive);
router.post('/projects/:id/github/push', projectController.pushGitHub);

// Permintaan client
router.get('/project-requests', projectRequestController.list);
router.post('/project-requests', projectRequestController.create);
router.get('/project-requests/:id', projectRequestController.detail);
router.put('/project-requests/:id', projectRequestController.update);
router.patch('/project-requests/:id', projectRequestController.update);
router.delete('/project-requests/:id', projectRequestController.remove);
router.post('/project-requests/:id/create-project', projectRequestController.createProjectFromRequest);

// Maintenance
router.get('/maintenance/tasks', maintenanceController.listTasksHandler);
router.post('/maintenance/tasks', maintenanceController.createTaskHandler);
router.get('/maintenance/tasks/:id', maintenanceController.taskDetail);
router.put('/maintenance/tasks/:id', maintenanceController.updateTaskHandler);
router.patch('/maintenance/tasks/:id', maintenanceController.updateTaskHandler);
router.delete('/maintenance/tasks/:id', maintenanceController.deleteTaskHandler);
router.post('/maintenance/tasks/:id/run', maintenanceController.runTaskHandler);
router.get('/maintenance/upcoming', maintenanceController.upcomingHandler);
router.get('/maintenance/logs', maintenanceController.listLogsHandler);
router.get('/maintenance/logs/:id', maintenanceController.logDetail);

// Aktivitas AI, laporan, file proyek
router.get('/ai-activities', activityController.listActivitiesHandler);
router.get('/ai-activities/:id', activityController.activityDetail);
router.get('/reports', activityController.listReportsHandler);
router.post('/reports', activityController.createReportHandler);
router.get('/reports/:id', activityController.reportDetail);
router.put('/reports/:id', activityController.updateReportHandler);
router.patch('/reports/:id', activityController.updateReportHandler);
router.delete('/reports/:id', activityController.deleteReportHandler);
router.get('/project-files', activityController.listProjectFilesHandler);
router.get('/project-files/:id', activityController.projectFileDetail);

export default router;
