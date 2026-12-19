const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const dotenv = require('dotenv');
const { requireAuth } = require('../middleware/auth');
const { projectTemplate } = require('../services/templates');
const { safeProjectPath, resolveInside } = require('../utils/paths');

function createApiRouter({ runtime, workspaceRoot, publicConfig, hostedMode = false, executionEnabled = true }) {
  const router = express.Router();
  router.get('/config', (_req, res) => res.json(publicConfig));
  router.get('/health', (_req, res) => res.json({ ok: true, mode: hostedMode ? 'hosted' : 'local', runtime: executionEnabled ? 'available' : 'disabled', executionEnabled }));
  router.use(requireAuth);

  async function ownedProject(req, res) {
    const { data, error } = await req.supabase.from('projects').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    if (error) throw error;
    if (!data) { res.status(404).json({ error: 'Project not found.' }); return null; }
    return data;
  }

  async function activity(req, projectId, eventType, details = {}) {
    const { error } = await req.supabase.from('activity_events').insert({ user_id: req.user.id, project_id: projectId, event_type: eventType, details });
    if (error) console.warn('Activity event was not saved:', error.message);
  }

  router.get('/me', async (req, res, next) => {
    try {
      const { data } = await req.supabase.from('user_profiles').select('*').eq('id', req.user.id).maybeSingle();
      res.json({ user: { id: req.user.id, email: req.user.email, metadata: req.user.user_metadata || {} }, profile: data || null });
    } catch (error) { next(error); }
  });

  router.put('/me/profile', async (req, res, next) => {
    try {
      const displayName = String(req.body.display_name || '').trim().slice(0, 80);
      const { data, error } = await req.supabase.from('user_profiles').upsert({ id: req.user.id, display_name: displayName, updated_at: new Date().toISOString() }).select().single();
      if (error) throw error;
      res.json({ profile: data });
    } catch (error) { next(error); }
  });

  router.get('/projects', async (req, res, next) => {
    try {
      const { data, error } = await req.supabase.from('projects').select('*').order('updated_at', { ascending: false });
      if (error) throw error;
      const running = new Set(runtime.list(req.user.id).filter((item) => item.status === 'running').map((item) => item.projectId));
      res.json({ projects: (data || []).map((item) => ({ ...item, local_status: running.has(item.id) ? 'running' : 'stopped' })) });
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
      const { data: project, error } = await req.supabase.from('projects').insert({ user_id: req.user.id, name, description, runtime: projectRuntime, startup_file: template.startupFile }).select().single();
      if (error) throw error;
      const files = template.files.map((file) => ({ project_id: project.id, ...file }));
      const { error: fileError } = await req.supabase.from('project_files').insert(files);
      if (fileError) {
        await req.supabase.from('projects').delete().eq('id', project.id).eq('user_id', req.user.id);
        throw fileError;
      }
      await runtime.prepareWorkspace(project.id, template.files);
      await activity(req, project.id, 'project_created', { name, runtime: projectRuntime, integration });
      res.status(201).json({ project, files: template.files });
    } catch (error) { next(error); }
  });

  router.get('/projects/:id', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const { data: files, error } = await req.supabase.from('project_files').select('*').eq('project_id', project.id).order('path');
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
      const { data, error } = await req.supabase.from('projects').update(updates).eq('id', project.id).select().single();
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
      const { data, error } = await req.supabase.from('project_files').upsert({ project_id: project.id, path: filePath, content, updated_at: new Date().toISOString() }, { onConflict: 'project_id,path' }).select().single();
      if (error) throw error;
      const root = path.resolve(workspaceRoot, project.id);
      const target = resolveInside(root, filePath);
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fs.writeFile(target, content, { mode: 0o600 });
      await req.supabase.from('projects').update({ updated_at: new Date().toISOString() }).eq('id', project.id);
      res.json({ file: data });
    } catch (error) { next(error); }
  });

  router.post('/projects/:id/files', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res);
      if (!project) return;
      const filePath = safeProjectPath(req.body.path);
      const { data, error } = await req.supabase.from('project_files').insert({ project_id: project.id, path: filePath, content: String(req.body.content || '') }).select().single();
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
      const { error } = await req.supabase.from('project_files').delete().eq('project_id', project.id).eq('path', filePath);
      if (error) throw error;
      const root = path.resolve(workspaceRoot, project.id);
      await fs.rm(resolveInside(root, filePath), { force: true });
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  function envPath(projectId) { return path.resolve(workspaceRoot, projectId, '.env.local'); }
  async function readEnv(projectId) {
    try { const raw = await fs.readFile(envPath(projectId), 'utf8'); return { data: dotenv.parse(raw) }; }
    catch (error) { if (error.code === 'ENOENT') return { data: {} }; throw error; }
  }

  router.get('/projects/:id/env', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      if (!executionEnabled) return res.status(409).json({ error: 'Environment variables are only available to the local runner. This hosted deployment does not store bot secrets.' });
      const { data } = await readEnv(project.id);
      res.json({ keys: Object.keys(data), available: true });
    } catch (error) { next(error); }
  });

  router.put('/projects/:id/env', async (req, res, next) => {
    try {
      const project = await ownedProject(req, res); if (!project) return;
      if (!executionEnabled) return res.status(409).json({ error: 'Bot secrets can only be saved by the local runner. This hosted deployment does not store bot secrets.' });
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
      if (!executionEnabled) return res.status(409).json({ error: 'Bot execution is disabled on the hosted website. Run bots on the user’s own computer using a local runner.' });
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
      if (!executionEnabled) return res.status(409).json({ error: 'Bot execution is disabled on the hosted website.' });
      const stopped = runtime.stop(project.id, req.user.id);
      if (stopped) await activity(req, project.id, 'bot_stopped');
      res.json({ stopped });
    } catch (error) { next(error); }
  });

  router.get('/runtime', (req, res) => res.json({ processes: executionEnabled ? runtime.list(req.user.id) : [], executionEnabled, mode: hostedMode ? 'hosted' : 'local', limits: { concurrentProcesses: executionEnabled ? runtime.maxProcesses : 0 } }));

  router.get('/activity', async (req, res, next) => {
    try {
      const { data, error } = await req.supabase.from('activity_events').select('id,event_type,details,created_at,project_id').order('created_at', { ascending: false }).limit(12);
      if (error) throw error;
      res.json({ events: data || [] });
    } catch (error) { next(error); }
  });

  return router;
}

module.exports = { createApiRouter };
