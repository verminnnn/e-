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

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '1.2mb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', createApiRouter({ runtime, workspaceRoot, hostedMode, executionEnabled, publicConfig: supabasePublicConfig }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: '1h' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.use((error, _req, res, _next) => {
  console.error(error);
  const status = error.code === '23505' ? 409 : 500;
  res.status(status).json({ error: status === 500 ? 'The server could not complete that request.' : 'That record already exists.' });
});

const wss = new WebSocket.Server({ noServer: true, maxPayload: 4096 });
const sockets = new Set();
server.on('upgrade', (request, socket, head) => {
  if (request.url !== '/ws') return socket.destroy();
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
});
wss.on('connection', (ws) => {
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

runtime.on('log', (entry) => {
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN && ws._ebotUserId === entry.userId && (!ws._ebotProject || ws._ebotProject === entry.projectId)) {
      ws.send(JSON.stringify({ type: 'log', ...entry }));
    }
  }
});
runtime.on('status', (entry) => {
  const record = runtime.processes.get(entry.projectId);
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN && record && ws._ebotUserId === record.userId) {
      ws.send(JSON.stringify({ type: 'status', ...entry }));
    }
  }
});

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
