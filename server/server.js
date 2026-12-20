require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const WebSocket = require('ws');
const { publicClient, publicConfig: supabasePublicConfig } = require('./services/supabase');
const { RuntimeManager } = require('./services/runtime-manager');
const { RunnerHub } = require('./services/runner-hub');
const { authenticateRunnerToken } = require('./services/runner-auth');
const { createApiRouter } = require('./routes/api');

const app = express();
const server = http.createServer(app);
// Enzonic Node.js Hosting supplies SERVER_PORT. Other platforms may supply PORT.
const assignedPort = process.env.SERVER_PORT || process.env.PORT || '';
const hostedMode = process.env.EBOT_HOSTED_MODE === 'true'
  || Boolean(process.env.SERVER_PORT)
  || (Boolean(process.env.PORT) && !['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST))
  || process.env.HOST === '0.0.0.0';

// Public hosting must bind to all interfaces. Local installs stay private by default.
const host = hostedMode ? '0.0.0.0' : (process.env.HOST || '127.0.0.1');
const port = assignedPort ? Number(assignedPort) : 4317;

if (hostedMode && !assignedPort) {
  throw new Error('Hosted mode requires the port assigned by the host (SERVER_PORT or PORT).');
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid listening port: ${assignedPort || port}`);
}
// Do not execute untrusted user projects on a shared public hosting server.
const executionEnabled = !hostedMode;
const workspaceRoot = path.resolve(process.env.WORKSPACE_DIR || '.ebot/workspaces');
fs.mkdirSync(workspaceRoot, { recursive: true, mode: 0o700 });
const runtime = new RuntimeManager(workspaceRoot);
const runnerHub = new RunnerHub();

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '1.2mb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', createApiRouter({ runtime, runnerHub, workspaceRoot, hostedMode, executionEnabled, publicConfig: supabasePublicConfig }));
app.get('/download/ebot-runner.js', (_req, res, next) => {
  res.download(path.join(__dirname, '..', 'runner', 'ebot-runner.js'), 'ebot-runner.js', (error) => {
    if (error) next(error);
  });
});
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: '1h' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.use((error, _req, res, _next) => {
  console.error(error);
  const status = error.code === '23505' ? 409 : 500;
  res.status(status).json({ error: status === 500 ? 'The server could not complete that request.' : 'That record already exists.' });
});

const viewerWss = new WebSocket.Server({ noServer: true, maxPayload: 16384 });
const runnerWss = new WebSocket.Server({ noServer: true, maxPayload: 8 * 1024 * 1024 });
const sockets = new Set();

server.on('upgrade', (request, socket, head) => {
  if (request.url === '/ws') {
    viewerWss.handleUpgrade(request, socket, head, (ws) => viewerWss.emit('connection', ws, request));
    return;
  }
  if (request.url === '/ws/runner') {
    runnerWss.handleUpgrade(request, socket, head, (ws) => runnerWss.emit('connection', ws, request));
    return;
  }
  socket.destroy();
});

viewerWss.on('connection', (ws) => {
  let userId = null;
  let projectId = null;
  const authTimeout = setTimeout(() => ws.close(4401, 'Authentication required'), 5000);
  ws.on('message', async (buffer) => {
    try {
      const payload = JSON.parse(buffer.toString());
      if (!userId) {
        if (payload.type !== 'auth' || typeof payload.token !== 'string') throw new Error('Authentication required');
        const { data, error } = await publicClient.auth.getUser(payload.token);
        if (error || !data.user) throw new Error('Invalid session');
        userId = data.user.id;
        ws._ebotUserId = userId;
        sockets.add(ws);
        clearTimeout(authTimeout);
        ws.send(JSON.stringify({ type: 'ready' }));
        return;
      }
      if (payload.type === 'subscribe' && typeof payload.projectId === 'string') {
        projectId = payload.projectId;
        ws._ebotProject = projectId;
      }
    } catch {
      clearTimeout(authTimeout);
      ws.close(4401, 'Invalid session');
    }
  });
  ws.on('close', () => { clearTimeout(authTimeout); sockets.delete(ws); });
});

runnerWss.on('connection', (ws) => {
  let userId = null;
  let deviceToken = null;
  const authTimeout = setTimeout(() => ws.close(4401, 'Runner authentication required'), 8000);
  const pingTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'server_ping' }));
  }, 30000);

  ws.on('message', async (buffer) => {
    try {
      const payload = JSON.parse(buffer.toString());
      if (!userId) {
        if (payload.type !== 'runner_auth' || typeof payload.deviceToken !== 'string') {
          throw new Error('Pair this PC from the e&Bot dashboard first.');
        }
        const device = await authenticateRunnerToken(payload.deviceToken);
        if (!device) throw new Error('This PC runner key is invalid or has been revoked. Pair the PC again.');
        userId = device.user_id;
        deviceToken = payload.deviceToken;
        runnerHub.attach(userId, ws, device.device_name || payload.deviceName, device.device_id);
        clearTimeout(authTimeout);
        ws.send(JSON.stringify({ type: 'runner_ready' }));
        return;
      }

      if (payload.type === 'heartbeat') {
        if (typeof payload.deviceToken !== 'string' || payload.deviceToken !== deviceToken) {
          ws.close(4401, 'Runner credential changed');
          return;
        }
        const device = await authenticateRunnerToken(deviceToken);
        if (!device || device.user_id !== userId || device.device_id !== ws._ebotRunnerDeviceId) {
          ws.close(4401, 'Runner key has been revoked');
          return;
        }
        runnerHub.touch(userId, ws);
        return;
      }
      runnerHub.handleMessage(userId, payload);
    } catch (error) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'runner_error', message: error.message || 'Runner message rejected.' }));
      }
      if (!userId) ws.close(4401, 'Invalid runner session');
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    clearInterval(pingTimer);
    if (userId) runnerHub.detach(userId, ws);
  });
});

function broadcastToUser(userId, payload) {
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN && ws._ebotUserId === userId
      && (!ws._ebotProject || !payload.projectId || ws._ebotProject === payload.projectId)) {
      ws.send(JSON.stringify(payload));
    }
  }
}
runtime.on('log', (entry) => broadcastToUser(entry.userId, { type: 'log', ...entry }));
runtime.on('status', (entry) => {
  const record = runtime.processes.get(entry.projectId);
  if (record) broadcastToUser(record.userId, { type: 'status', ...entry });
});
runnerHub.on('event', (entry) => broadcastToUser(entry.userId, entry));

server.listen(port, host, () => {
  console.log(`e&Bot is listening on ${host}:${port}`);
  console.log(hostedMode
    ? 'Hosted mode: project execution and project secrets are disabled on this public server.'
    : 'Local mode: bot processes run on this computer. Keep this service bound to localhost.');
});

function shutdown() {
  for (const record of runtime.processes.values()) runtime.stop(record.projectId, record.userId);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
