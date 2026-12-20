const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { requireProjectApiToken } = require('../middleware/project-api-auth');
const { createProjectApiToken, hashProjectApiToken } = require('../services/project-api-keys');
const { projectTemplate } = require('../services/templates');
const { safeProjectPath } = require('../utils/paths');
const fs = require('node:fs/promises');
const path = require('node:path');
const dotenv = require('dotenv');

function createApiRouter({ runtime, workspaceRoot, publicConfig, hostedMode = false, executionEnabled = true }) {
  const router = express.Router();
  router.get('/config', (_req, res) => res.json(publicConfig));
  router.get('/health', (_req, res) => res.json({
    ok: true,
    mode: hostedMode ? 'hosted' : 'local',
    runtime: executionEnabled ? 'available' : 'disabled',
    executionEnabled,
    projectApi: 'v1'
  }));

  // External bot scripts authenticate with a project-specific e&Bot token.
  const projectApiLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });
  router.use('/v1/bot', projectApiLimit, requireProjectApiToken);

  router.get('/v1/bot', async (req, res, next) => {
    try {
      const db = req.projectApi.supabase;
      const { data: bot, error } = await db.from('projects')
        .select('id,name,description,runtime,startup_file,created_at,updated_at')
        .eq('id', req.projectApi.projectId).maybeSingle();
      if (error) throw error;
      if (!bot) return res.status(404).json({ error: 'Bot project not found.' });
      const { data: status, error: statusError } = await db.from('bot_status')
        .select('status,runtime,message,metadata,heartbeat_at')
        .eq('project_id', bot.id).maybeSingle();
      if (statusError) throw statusError;
      res.json({ bot, status: status || { status: 'offline', heartbeat_at: null } });
    } catch (error) { next(error); }
  });

  router.get('/v1/bot/files', async (req, res, next) => {
    try {
      const { data, error } = await req.projectApi.supabase.from('project_files')
        .select('path,content,updated_at').eq('project_id', req.projectApi.projectId).order('path');
      if (error) throw error;
      res.json({ files: data || [] });
    } catch (error) { next(error); }
  });

  router.post('/v1/bot/heartbeat', async (req, res, next) => {
    try {
      const status = ['online', 'idle', 'error', 'offline'].includes(req.body.status) ? req.body.status : 'online';
      const runtimeName = ['python', 'javascript'].includes(req.body.runtime) ? req.body.runtime : 'unknown';
      const message = String(req.body.message || '').slice(0, 400);
      const metadata = req.body.metadata && typeof req.body.metadata === 'object' && !Array.isArray(req.body.metadata)
        ? req.body.metadata : {};
      if (JSON.stringify(metadata).length > 4096) return res.status(400).json({ error: 'Heartbeat metadata is limited to 4 KB.' });
      const now = new Date().toISOString();
      const { error } = await req.projectApi.supabase.from('bot_status').upsert({
        project_id: req.projectApi.projectId,
        user_id: req.projectApi.userId,
        status,
        runtime: runtimeName,
        message,
        metadata,
        heartbeat_at: now,
        updated_at: now
      }, { onConflict: 'project_id' });
      if (error) throw error;
      res.json({ ok: true, status, heartbeat_at: now });
    } catch (error) { next(error); }
  });

  // Claim all currently queued commands in one atomic UPDATE so two polling
  // clients cannot both receive the same pending command.
  router.get('/v1/bot/commands', async (req, res, next) => {
    try {
      const now = new Date().toISOString();
      const { data, error } = await req.projectApi.supabase.from('bot_commands')
        .update({ status: 'claimed', claimed_at: now })
        .eq('project_id', req.projectApi.projectId)
        .eq('status', 'pending')
        .select('id,command_type,payload,created_at');
      if (error) throw error;
      res.json({ commands: data || [] });
    } catch (error) { next(error); }
  });

  router.post('/v1/bot/commands/:commandId/complete', async (req, res, next) => {
    try {
      if (!/^[0-9a-f-]{36}$/i.test(req.params.commandId)) return res.status(400).json({ error: 'Invalid command ID.' });
      const success = req.body.success !== false;
      const result = String(req.body.result || '').slice(0, 2000);
      const now = new Date().toISOString();
      const { data, error } = await req.projectApi.supabase.from('bot_commands')
        .update({
          status: success ? 'completed' : 'failed',
          result,
          completed_at: now
        })
        .eq('id', req.params.commandId)
        .eq('project_id', req.projectApi.projectId)
        .eq('status', 'claimed')
        .select('id,status,result')
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Command not found or already completed.' });
      res.json({ command: data });
    } catch (error) { next(error); }
  });

  router.post('/v1/bot/logs', async (req, res, next) => {
    try {
      const message = String(req.body.message || '').trim();
      if (!message || message.length > 4000) return res.status(400).json({ error: 'Log messages must contain 1–4000 characters.' });
      const level = ['debug', 'info', 'warn', 'error'].includes(req.body.level) ? req.body.level : 'info';
      const kind = req.body.kind === 'chat' ? 'chat' : 'log';
      const { data, error } = await req.projectApi.supabase.from('bot_logs').insert({
        project_id: req.projectApi.projectId,
        level,
        kind,
        direction: 'bot',
        message
      }).select('id,level,kind,direction,message,created_at').single();
      if (error) throw error;
      res.status(201).json({ log: data });
    } catch (error) { next(error); }
  });

  // The website's signed-in user can manage API credentials and read bot activity.
  router.use(requireAuth);

  async function ownedProject(req, res) {
    const { data, error } = await req.supabase.from('projects').select('*')
      .eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    if (error) throw error;
    if (!data) { res.status(404).json({ error: 'Project not found.' }); return null; }
    return data;
  }

  async function activity(req, projectId, eventType, details = {}) {
    const { error } = await req.supabase.from('activity_events').insert({
      user_id: req.user.id, project_id: projectId, event_type: eventType, details
    });
    if (error) console.warn('Activity event was not saved:', error.message);
  }

  router.get('/me', async (req, res, next) => {
    try {
      const { data } = await req.supabase.from('user_profiles').select('*')
        .eq('id', req.user.id).maybeSingle();
      res.json({ user: { id: req.user.id, email: req.user.email, metadata: req.user.user_metadata || {} }, profile: data || null });
    } catch (error) { next(error); }
  });

  router.put('/me/profile', async (req, res, next) => {
    try {
      const displayName = String(req.body.display_name || '').trim().slice(0, 80);
      const { data, error } = await req.supabase.from('user_profiles')
        .upsert({ id: req.user.id, display_name: displayName, updated_at: new Date().toISOString() })
        .select().single();
      if (error) throw error;
      res.json({ profile: data });
    } catch (error) { next(error); }
  });

  router.get('/projects', async (req, res, next) => {
    try {
      const { data, error } = await req.supabase.from('projects').select('*').order('updated_at', { ascending: false });
      if (error) throw error;
      const { data: statuses, error: statusError } = await req.supabase.from('bot_status')
        .select('project_id,status,heartbeat_at');
      if (statusError) throw statusError;
      const statusByProject = new Map((statuses || []).map((item) => {
        const recent = Date.now() - new Date(item.heartbeat_at).getTime() < 45_000;
        return [item.project_id, recent ? item.status : 'offline'];
      }));
      const running = new Set(executionEnabled ? runtime.list(req.user.id)
        .filter((item) => item.status === 'running').map((item) => item.projectId) : []);
      res.json({ projects: (data || []).map((item) => ({
        ...item,
        local_status: running.has(item.id) ? 'running' : 'stopped',
        api_status: statusByProject.get(item.id) || 'offline'
      })) });
    } catch (error) { next(error); }
  });

  router.post('/projects', async (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim().slice(0, 100);
      const description = String(req.body.description || '').trim().slice(0, 500);
      const projectRuntime = req.body.runtime === 'python' ? 'python' : 'javascript';
      if (!name) return res.status(400).json({ error: 'Project name is required.' });
      const integration = req.body.integration === 'discord' ? 'discord' : 'general';
      const template = projectTemplate(projectRuntime, integration);
      const { data: project, error } = await req.supabase.from('projects')
        .insert({ user_id: req.user.id, name, description, runtime: projectRuntime, startup_file: template.startupFile })
        .select().single();
      if (error) throw error;
      const files = template.files.map((file) => ({ project_id: project.id, ...file }));
      const { error: fileError } = await req.supabase.from('project_files').insert(files);
      if (fileError) {
        await req.supabase.from('projects').delete().eq('id', project.id).eq('user_id', req.user.id);
        throw fileError;
      }
      if (executionEnabled) await runtime.prepareWorkspace(project.id, template.files);
      await activity(req, project.id, 'project_created', { name, runtime: projectRuntime, integration });
      res.status(201).json({ project, files: template.files });
    } catch (error) { next(error); }
  });

  router.get('/projects/:id', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const { data: files, error } = await req.supabase.from('project_files')
        .select('*').eq('project_id', project.id).order('path');
      if (error) throw error;
      const { data: envFile } = executionEnabled ? await readEnv(project.id) : { data: {} };
      res.json({ project, files: files || [], envKeys: Object.keys(envFile || {}), executionEnabled });
    } catch (error) { next(error); }
  });

  router.patch('/projects/:id', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const updates = {};
      if (typeof req.body.name === 'string') updates.name = req.body.name.trim().slice(0, 100);
      if (typeof req.body.startup_file === 'string') updates.startup_file = safeProjectPath(req.body.startup_file);
      if (typeof req.body.description === 'string') updates.description = req.body.description.trim().slice(0, 500);
      updates.updated_at = new Date().toISOString();
      const { data, error } = await req.supabase.from('projects').update(updates)
        .eq('id', project.id).select().single();
      if (error) throw error;
      res.json({ project: data });
    } catch (error) { next(error); }
  });

  router.put('/projects/:id/file', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const filePath = safeProjectPath(req.body.path);
      const content = String(req.body.content ?? '');
      if (content.length > 1024 * 1024) return res.status(413).json({ error: 'Files are limited to 1 MB in this release.' });
      const { data, error } = await req.supabase.from('project_files')
        .upsert({ project_id: project.id, path: filePath, content, updated_at: new Date().toISOString() }, { onConflict: 'project_id,path' })
        .select().single();
      if (error) throw error;
      await req.supabase.from('projects').update({ updated_at: new Date().toISOString() }).eq('id', project.id);
      if (executionEnabled) {
        // A local development install can mirror files to its own workspace.
        const root = path.resolve(workspaceRoot, project.id);
        const target = path.resolve(root, filePath);
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await fs.writeFile(target, content, { mode: 0o600 });
      }
      res.json({ file: data });
    } catch (error) { next(error); }
  });

  router.post('/projects/:id/files', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const filePath = safeProjectPath(req.body.path);
      const { data, error } = await req.supabase.from('project_files')
        .insert({ project_id: project.id, path: filePath, content: String(req.body.content || '') }).select().single();
      if (error) throw error;
      res.status(201).json({ file: data });
    } catch (error) { next(error); }
  });

  router.delete('/projects/:id/file', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const filePath = safeProjectPath(req.body.path);
      if (filePath === project.startup_file) return res.status(400).json({ error: 'Change the startup file before deleting it.' });
      const { error } = await req.supabase.from('project_files').delete()
        .eq('project_id', project.id).eq('path', filePath);
      if (error) throw error;
      if (executionEnabled) {
        const root = path.resolve(workspaceRoot, project.id);
        await fs.rm(path.join(root, filePath), { force: true });
      }
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  function envPath(projectId) { return path.resolve(workspaceRoot, projectId, '.env.local'); }
  async function readEnv(projectId) {
    try { return { data: dotenv.parse(await fs.readFile(envPath(projectId), 'utf8')) }; }
    catch (error) { if (error.code === 'ENOENT') return { data: {} }; throw error; }
  }

  router.get('/projects/:id/env', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      if (!executionEnabled) return res.status(409).json({ error: 'Environment variables are not stored on the hosted website. Set them on your own PC.' });
      const { data } = await readEnv(project.id);
      res.json({ keys: Object.keys(data), available: true });
    } catch (error) { next(error); }
  });

  router.put('/projects/:id/env', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      if (!executionEnabled) return res.status(409).json({ error: 'Environment variables are not stored on the hosted website. Set them on your own PC.' });
      const entries = req.body.variables;
      if (!Array.isArray(entries) || entries.length > 100) return res.status(400).json({ error: 'Invalid environment variable list.' });
      const values = {};
      const { data: previousValues } = await readEnv(project.id);
      for (const entry of entries) {
        const key = String(entry.key || '');
        const value = entry.value === null || entry.value === undefined ? (previousValues[key] ?? '') : String(entry.value);
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) || value.length > 4000) return res.status(400).json({ error: `Invalid environment variable: ${key}` });
        values[key] = value;
      }
      const root = path.resolve(workspaceRoot, project.id);
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const serialized = Object.entries(values).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n') + '\n';
      await fs.writeFile(envPath(project.id), serialized, { mode: 0o600 });
      res.json({ keys: Object.keys(values) });
    } catch (error) { next(error); }
  });

  router.post('/projects/:id/run', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      if (!executionEnabled) return res.status(409).json({ error: 'Bot code runs on your own PC. Start your script there using the command shown in Studio.' });
      const { data: files, error } = await req.supabase.from('project_files').select('path,content').eq('project_id', project.id);
      if (error) throw error;
      const { data: env } = await readEnv(project.id);
      const status = await runtime.start({ project, files: files || [], env: env || {} });
      await activity(req, project.id, 'bot_started', { runtime: project.runtime });
      res.json({ process: status });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.post('/projects/:id/stop', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      if (!executionEnabled) return res.status(409).json({ error: 'Bot code runs on your own PC. Stop the script on that computer.' });
      const stopped = runtime.stop(project.id, req.user.id);
      if (stopped) await activity(req, project.id, 'bot_stopped');
      res.json({ stopped });
    } catch (error) { next(error); }
  });

  router.get('/runtime', (req, res) => res.json({
    processes: executionEnabled ? runtime.list(req.user.id) : [],
    executionEnabled,
    mode: hostedMode ? 'hosted' : 'local',
    limits: { concurrentProcesses: executionEnabled ? runtime.maxProcesses : 0 }
  }));

  // Project-specific API credential management.
  router.get('/projects/:id/api', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      const [{ data: key, error: keyError }, { data: status, error: statusError }, { data: logs, error: logsError }] = await Promise.all([
        req.supabase.from('project_api_keys').select('id,token_prefix,created_at,last_used_at')
          .eq('project_id', project.id).is('revoked_at', null).maybeSingle(),
        req.supabase.from('bot_status').select('status,runtime,message,heartbeat_at')
          .eq('project_id', project.id).maybeSingle(),
        req.supabase.from('bot_logs').select('id,level,kind,direction,message,created_at')
          .eq('project_id', project.id).order('created_at', { ascending: false }).limit(60)
      ]);
      if (keyError) throw keyError;
      if (statusError) throw statusError;
      if (logsError) throw logsError;
      res.json({ key: key || null, status: status || { status: 'offline', heartbeat_at: null }, logs: logs || [] });
    } catch (error) { next(error); }
  });

  router.post('/projects/:id/api/key', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      const token = createProjectApiToken();
      const now = new Date().toISOString();
      const { error: revokeError } = await req.supabase.from('project_api_keys')
        .update({ revoked_at: now }).eq('project_id', project.id).is('revoked_at', null);
      if (revokeError) throw revokeError;
      const { data, error } = await req.supabase.from('project_api_keys').insert({
        project_id: project.id,
        user_id: req.user.id,
        token_hash: hashProjectApiToken(token),
        token_prefix: token.slice(0, 14)
      }).select('id,token_prefix,created_at').single();
      if (error) throw error;
      await activity(req, project.id, 'project_api_key_created', { token_prefix: data.token_prefix });
      // The raw credential is returned once and is never stored.
      res.status(201).json({ key: data, token });
    } catch (error) { next(error); }
  });

  router.delete('/projects/:id/api/key', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      const { error } = await req.supabase.from('project_api_keys')
        .update({ revoked_at: new Date().toISOString() })
        .eq('project_id', project.id).is('revoked_at', null);
      if (error) throw error;
      await activity(req, project.id, 'project_api_key_revoked');
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  router.post('/projects/:id/api/commands', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      const message = String(req.body.message || '').trim();
      if (!message || message.length > 4000) return res.status(400).json({ error: 'Messages must contain 1–4000 characters.' });
      const commandType = ({
        '/start': 'start', '/run': 'start', '/stop': 'stop',
        '/restart': 'restart', '/status': 'status'
      })[message.toLowerCase()] || 'message';
      const { data, error } = await req.supabase.from('bot_commands').insert({
        project_id: project.id,
        user_id: req.user.id,
        command_type: commandType,
        payload: { text: message }
      }).select('id,command_type,payload,created_at').single();
      if (error) throw error;
      const { error: logError } = await req.supabase.from('bot_logs').insert({
        project_id: project.id,
        level: 'info',
        kind: 'chat',
        direction: 'system',
        message
      });
      if (logError) console.warn('Chat message log was not saved:', logError.message);
      res.status(202).json({ command: data, accepted: true });
    } catch (error) { next(error); }
  });

  router.get('/projects/:id/api/updates', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      const [{ data: status, error: statusError }, { data: logs, error: logsError }] = await Promise.all([
        req.supabase.from('bot_status').select('status,runtime,message,heartbeat_at')
          .eq('project_id', project.id).maybeSingle(),
        req.supabase.from('bot_logs').select('id,level,kind,direction,message,created_at')
          .eq('project_id', project.id).order('created_at', { ascending: false }).limit(60)
      ]);
      if (statusError) throw statusError;
      if (logsError) throw logsError;
      const recent = status?.heartbeat_at && Date.now() - new Date(status.heartbeat_at).getTime() < 45_000;
      res.json({
        status: recent ? status : { ...(status || {}), status: 'offline' },
        logs: (logs || []).reverse()
      });
    } catch (error) { next(error); }
  });

  router.get('/activity', async (req, res, next) => {
    try {
      const { data, error } = await req.supabase.from('activity_events')
        .select('id,event_type,details,created_at,project_id')
        .order('created_at', { ascending: false }).limit(12);
      if (error) throw error;
      res.json({ events: data || [] });
    } catch (error) { next(error); }
  });

  return router;
}

module.exports = { createApiRouter };
