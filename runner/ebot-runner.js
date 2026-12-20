#!/usr/bin/env node
'use strict';

// e&Bot PC Runner. Requires Node.js 22.4+.
// Uses an outbound WSS connection; it does not open a listening port on your PC.

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const readline = require('node:readline/promises');

const DEFAULT_APP_URL = 'https://ascida.enzonic.dev';
const DATA_DIR = path.join(os.homedir(), '.ebot-runner');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const WORKSPACES = path.join(DATA_DIR, 'workspaces');
const ENV_DIR = path.join(DATA_DIR, 'env');
const processes = new Map();
let globalConfig = null;
let socket = null;
let shuttingDown = false;
let reconnectDelay = 1500;

function say(message) { process.stdout.write(`[e&Bot] ${message}\n`); }
function send(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function saveConfig(config) {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  try { await fs.chmod(CONFIG_FILE, 0o600); } catch {}
}
async function loadConfig() {
  try { return JSON.parse(await fs.readFile(CONFIG_FILE, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot read runner settings: ${error.message}`);
  }
}
function safeProjectPath(relative) {
  if (typeof relative !== 'string' || !relative.trim()) throw new Error('Invalid project file path.');
  const normalized = relative.replace(/\\/g, '/').trim();
  const parts = normalized.split('/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)
    || parts.some((part) => !part || part === '.' || part === '..' || part.startsWith('.env'))
    || parts.some((part) => part.length > 100) || normalized.length > 240) {
    throw new Error('The project contains an unsafe file path.');
  }
  return parts.join(path.sep);
}
function projectRoot(projectId) {
  if (!/^[0-9a-f-]{20,64}$/i.test(projectId)) throw new Error('Invalid project ID.');
  return path.join(WORKSPACES, projectId);
}
function envFile(projectId) {
  if (!/^[0-9a-f-]{20,64}$/i.test(projectId)) throw new Error('Invalid project ID.');
  return path.join(ENV_DIR, `${projectId}.json`);
}
async function readProjectEnv(projectId) {
  try { return JSON.parse(await fs.readFile(envFile(projectId), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
async function writeProjectEnv(projectId, values) {
  await fs.mkdir(ENV_DIR, { recursive: true, mode: 0o700 });
  const target = envFile(projectId);
  await fs.writeFile(target, JSON.stringify(values, null, 2), { mode: 0o600 });
  try { await fs.chmod(target, 0o600); } catch {}
  send({ type: 'env_keys', projectId, keys: Object.keys(values) });
}

async function pair(code, appUrl, deviceName) {
  const response = await fetch(`${appUrl}/api/runner/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, deviceName })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.deviceToken || !body.wsUrl) {
    throw new Error(body.error || `Pairing failed (${response.status}).`);
  }
  const config = {
    appUrl, wsUrl: body.wsUrl, deviceId: body.deviceId,
    deviceToken: body.deviceToken, deviceName: body.deviceName || deviceName,
    pairedAt: new Date().toISOString()
  };
  await saveConfig(config);
  say('This PC is paired with your e&Bot account.');
  say(`Device credentials saved locally in: ${CONFIG_FILE}`);
  return config;
}

function reportLog(projectId, text, stream = 'stdout') {
  send({ type: 'log', projectId, text: String(text).slice(0, 12000), stream });
}
function reportStatus(projectId) {
  const record = processes.get(projectId);
  if (!record) return;
  send({
    type: 'status', projectId, status: record.status,
    runtime: record.project.runtime === 'python' ? 'python' : 'javascript',
    name: record.project.name, pid: record.child.pid || null,
    startedAt: record.startedAt, exitCode: record.exitCode ?? null
  });
}

async function syncProject(project, files) {
  if (!project || typeof project.id !== 'string' || !Array.isArray(files)) {
    throw new Error('The website sent incomplete project data.');
  }
  const root = projectRoot(project.id);
  await fs.mkdir(WORKSPACES, { recursive: true, mode: 0o700 });
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const rootStat = await fs.lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('The project workspace is not a normal directory. Remove it and try again.');
  }

  for (const file of files) {
    const relative = safeProjectPath(file.path);
    const segments = relative.split(path.sep);
    let parent = root;
    for (const segment of segments.slice(0, -1)) {
      parent = path.join(parent, segment);
      try {
        const stat = await fs.lstat(parent);
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          throw new Error('A project folder is a symbolic link or is not a directory.');
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await fs.mkdir(parent, { mode: 0o700 });
      }
    }
    const target = path.join(parent, segments.at(-1));
    try {
      const stat = await fs.lstat(target);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        await fs.rm(target, { recursive: true, force: true });
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await fs.writeFile(target, String(file.content ?? ''), { mode: 0o600 });
  }
  return root;
}

function runInstaller(command, args, cwd, projectId) {
  return new Promise((resolve, reject) => {
    reportLog(projectId, `Running ${command} ${args.join(' ')}…`, 'system');
    const child = spawn(command, args, {
      cwd, stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      windowsHide: true
    });
    child.stdout.on('data', (chunk) => reportLog(projectId, chunk.toString(), 'stdout'));
    child.stderr.on('data', (chunk) => reportLog(projectId, chunk.toString(), 'stderr'));
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}.`)));
  });
}
async function prepareDependencies(project, root, projectId) {
  if (project.runtime !== 'python') {
    const packagePath = path.join(root, 'package.json');
    try {
      const packageContent = await fs.readFile(packagePath, 'utf8');
      const packageJson = JSON.parse(packageContent);
      const dependencies = { ...(packageJson.dependencies || {}), ...(packageJson.devDependencies || {}) };
      if (Object.keys(dependencies).length) {
        const lockPath = path.join(root, 'package-lock.json');
        let lock = '';
        try { lock = await fs.readFile(lockPath, 'utf8'); } catch {}
        const fingerprint = crypto.createHash('sha256').update(packageContent + lock).digest('hex');
        const stamp = path.join(root, '.ebot-npm-fingerprint');
        let previous = '';
        try { previous = await fs.readFile(stamp, 'utf8'); } catch {}
        if (previous !== fingerprint) {
          reportLog(projectId, 'Installing Node.js dependencies on this PC…', 'system');
          await runInstaller('npm', ['install'], root, projectId);
          await fs.writeFile(stamp, fingerprint, { mode: 0o600 });
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not prepare Node.js packages: ${error.message}`);
    }
    return process.execPath;
  }

  const requirementsPath = path.join(root, 'requirements.txt');
  let requirements = '';
  try { requirements = await fs.readFile(requirementsPath, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const hasRequirements = requirements.split(/\r?\n/).some((line) => line.trim() && !line.trim().startsWith('#'));
  if (!hasRequirements) return process.platform === 'win32' ? 'py' : 'python3';

  const venv = path.join(root, '.venv');
  const python = process.platform === 'win32' ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');
  try { await fs.access(python); }
  catch {
    reportLog(projectId, 'Creating a project Python environment…', 'system');
    if (process.platform === 'win32') {
      try { await runInstaller('py', ['-3', '-m', 'venv', venv], root, projectId); }
      catch { await runInstaller('python', ['-m', 'venv', venv], root, projectId); }
    } else {
      await runInstaller('python3', ['-m', 'venv', venv], root, projectId);
    }
  }
  const fingerprint = crypto.createHash('sha256').update(requirements).digest('hex');
  const stamp = path.join(venv, '.ebot-requirements-fingerprint');
  let previous = '';
  try { previous = await fs.readFile(stamp, 'utf8'); } catch {}
  if (previous !== fingerprint) {
    reportLog(projectId, 'Installing Python packages on this PC…', 'system');
    await runInstaller(python, ['-m', 'pip', 'install', '-r', 'requirements.txt'], root, projectId);
    await fs.writeFile(stamp, fingerprint, { mode: 0o600 });
  }
  return python;
}

async function startProject(project, files) {
  const projectId = project.id;
  const existing = processes.get(projectId);
  if (existing && ['running', 'stopping'].includes(existing.status)) {
    throw new Error('This bot is already running. Use /restart to restart it.');
  }
  if ([...processes.values()].filter((item) => ['running', 'stopping'].includes(item.status)).length >= 5) {
    throw new Error('The PC runner supports up to five running projects at once.');
  }
  const root = await syncProject(project, files);
  const startup = safeProjectPath(project.startup_file || (project.runtime === 'python' ? 'main.py' : 'index.js'));
  const entry = path.resolve(root, startup);
  if (!entry.startsWith(root + path.sep)) throw new Error('The startup file is outside the project directory.');
  await fs.access(entry);

  const executable = await prepareDependencies(project, root, projectId);
  const env = await readProjectEnv(projectId);
  const child = spawn(executable, [entry], {
    cwd: root,
    env: { ...process.env, ...env, EBOT_PROJECT_ID: projectId, PYTHONUNBUFFERED: '1' },
    stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true
  });
  const record = { child, project, status: 'running', startedAt: new Date().toISOString(), exitCode: null };
  processes.set(projectId, record);
  reportStatus(projectId);
  child.stdout.on('data', (chunk) => reportLog(projectId, chunk.toString(), 'stdout'));
  child.stderr.on('data', (chunk) => reportLog(projectId, chunk.toString(), 'stderr'));
  child.on('error', (error) => reportLog(projectId, error.message, 'stderr'));
  child.on('close', (code, signal) => {
    record.status = 'stopped';
    record.exitCode = code;
    reportStatus(projectId);
    reportLog(projectId, `Process exited${code === null ? ` (${signal || 'unknown signal'})` : ` with code ${code}`}.`, 'system');
  });
  reportLog(projectId, `Started ${project.runtime} process on this PC.`, 'system');
}

async function stopProject(projectId) {
  const record = processes.get(projectId);
  if (!record || record.status !== 'running') return false;
  record.status = 'stopping';
  reportStatus(projectId);
  record.child.kill('SIGTERM');
  const closed = new Promise((resolve) => record.child.once('close', resolve));
  await Promise.race([closed, sleep(5500)]);
  if (record.child.exitCode === null && record.child.signalCode === null) record.child.kill('SIGKILL');
  return true;
}

async function handleCommand(message) {
  const projectId = message.project?.id || message.projectId;
  if (typeof projectId !== 'string') return;
  try {
    if (message.type === 'run_project') {
      await startProject(message.project, message.files);
    } else if (message.type === 'stop_project') {
      const stopped = await stopProject(projectId);
      if (!stopped) reportLog(projectId, 'No running process was found.', 'system');
    } else if (message.type === 'restart_project') {
      await stopProject(projectId);
      await startProject(message.project, message.files);
    } else if (message.type === 'sync_project') {
      await syncProject(message.project, message.files);
      reportLog(projectId, 'Project files synced to this PC.', 'system');
    } else if (message.type === 'project_input') {
      const record = processes.get(projectId);
      const input = String(message.text || '').slice(0, 4000);
      if (!record || record.status !== 'running' || !record.child.stdin.writable) {
        throw new Error('Start the bot first. Its chat input is not available while it is stopped.');
      }
      record.child.stdin.write(input + '\n');
    } else if (message.type === 'save_env') {
      if (!Array.isArray(message.variables) || message.variables.length > 100) throw new Error('Invalid environment variable list.');
      const previous = await readProjectEnv(projectId);
      const next = {};
      for (const item of message.variables) {
        const key = String(item.key || '');
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) throw new Error('Invalid environment variable name.');
        const value = item.value === null || item.value === undefined ? (previous[key] ?? '') : String(item.value);
        if (value.length > 4000) throw new Error(`Value for ${key} is too long.`);
        next[key] = value;
      }
      await writeProjectEnv(projectId, next);
      reportLog(projectId, 'Environment variables saved locally on this PC. Restart the bot to apply changes.', 'system');
    }
  } catch (error) {
    reportLog(projectId, error.message, 'stderr');
  }
}

async function reportAllEnvKeys() {
  try {
    const files = await fs.readdir(ENV_DIR);
    for (const file of files.filter((name) => name.endsWith('.json'))) {
      const projectId = file.slice(0, -5);
      if (!/^[0-9a-f-]{20,64}$/i.test(projectId)) continue;
      const values = await readProjectEnv(projectId);
      send({ type: 'env_keys', projectId, keys: Object.keys(values) });
    }
  } catch (error) {
    if (error.code !== 'ENOENT') say(`Could not read local environment-variable names: ${error.message}`);
  }
}

function connectOnce() {
  return new Promise((resolve) => {
    const ws = new WebSocket(globalConfig.wsUrl);
    socket = ws;
    let didConnect = false;
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'runner_auth', deviceToken: globalConfig.deviceToken, deviceName: globalConfig.deviceName }));
    });
    ws.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.type === 'runner_ready') {
        didConnect = true;
        reconnectDelay = 1500;
        say(`Connected to ${globalConfig.appUrl}. Bots will run on this PC.`);
        for (const projectId of processes.keys()) reportStatus(projectId);
        reportAllEnvKeys();
      } else if (message.type === 'server_ping') {
        send({ type: 'heartbeat', deviceToken: globalConfig.deviceToken });
      } else if (message.type === 'server_command') {
        handleCommand(message.command || {});
      } else if (message.type === 'runner_unpair') {
        unpairAndExit();
      } else if (message.type === 'runner_error') {
        const detail = message.message || 'The website reported a runner error.';
        say(detail);
        if (/revoked|invalid|credential changed|pair the pc again/i.test(detail)) unpairAndExit();
      }
    });
    ws.addEventListener('error', () => {});
    ws.addEventListener('close', () => {
      if (socket === ws) socket = null;
      resolve(didConnect);
    });
  });
}

async function unpairAndExit() {
  if (shuttingDown) return;
  shuttingDown = true;
  say('This PC was disconnected from your e&Bot account. Stopping local bots…');
  for (const projectId of processes.keys()) await stopProject(projectId);
  try { await fs.rm(CONFIG_FILE, { force: true }); } catch {}
  if (socket && socket.readyState === WebSocket.OPEN) socket.close(1000, 'Runner unpaired');
  process.exit(0);
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  say('Stopping local bots…');
  for (const projectId of processes.keys()) await stopProject(projectId);
  if (socket && socket.readyState === WebSocket.OPEN) socket.close(1000, 'Runner stopped');
  say('Runner stopped.');
  process.exit(0);
}

async function main() {
  if (typeof WebSocket === 'undefined') throw new Error('This runner requires Node.js 22.4 or newer.');
  const args = process.argv.slice(2);
  if (args[0] === '--pair') {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const code = args[1] || (await rl.question('Enter the one-time pairing key from e&Bot: ')).trim();
    rl.close();
    if (!code) throw new Error('A pairing key is required.');
    const urlArg = args.indexOf('--url');
    const appUrl = (urlArg >= 0 ? args[urlArg + 1] : DEFAULT_APP_URL).replace(/\/$/, '');
    globalConfig = await pair(code, appUrl, `${os.hostname()} (PC)`);
  } else {
    globalConfig = await loadConfig();
    if (!globalConfig) {
      say('This PC is not paired yet. Open e&Bot → Dashboard → Connect PC first.');
      say('Download the runner script and run: node ebot-runner.js --pair YOUR-ONE-TIME-KEY');
      process.exitCode = 1;
      return;
    }
  }

  await fs.mkdir(WORKSPACES, { recursive: true, mode: 0o700 });
  await fs.mkdir(ENV_DIR, { recursive: true, mode: 0o700 });
  say('Runner is starting. Keep this terminal open while you want your bots online.');
  while (!shuttingDown) {
    try { await connectOnce(); }
    catch (error) { say(error.message); }
    if (!shuttingDown) {
      say(`Connection closed. Reconnecting in ${Math.round(reconnectDelay / 1000)}s…`);
      await sleep(reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 1.7, 30000);
    }
  }
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
main().catch((error) => { say(error.message); process.exitCode = 1; });
