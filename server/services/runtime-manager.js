const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { safeProjectPath, resolveInside } = require('../utils/paths');

class RuntimeManager extends EventEmitter {
  constructor(workspaceRoot) {
    super();
    this.workspaceRoot = path.resolve(workspaceRoot);
    this.processes = new Map();
    this.maxProcesses = 5;
  }

  async prepareWorkspace(projectId, files) {
    const root = path.resolve(this.workspaceRoot, projectId);
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    for (const file of files) {
      const relative = safeProjectPath(file.path);
      const target = resolveInside(root, relative);
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fs.writeFile(target, file.content ?? '', { mode: 0o600 });
    }
    return root;
  }

  async start({ project, files, env = {} }) {
    const current = this.processes.get(project.id);
    if (current && (current.status === 'running' || current.status === 'stopping')) {
      throw new Error('This project is already running.');
    }
    if ([...this.processes.values()].filter((record) => record.status === 'running' || record.status === 'stopping').length >= this.maxProcesses) throw new Error(`The local runner allows up to ${this.maxProcesses} concurrent processes.`);
    const startup = safeProjectPath(project.startup_file);
    const root = await this.prepareWorkspace(project.id, files);
    const entry = resolveInside(root, startup);
    try { await fs.access(entry); } catch { throw new Error(`Startup file "${startup}" was not found. Save the file before running.`); }

    let executable = process.execPath;
    if (project.runtime === 'python') {
      const localPython = process.platform === 'win32'
        ? path.join(root, '.venv', 'Scripts', 'python.exe')
        : path.join(root, '.venv', 'bin', 'python');
      try { await fs.access(localPython); executable = localPython; }
      catch { executable = process.platform === 'win32' ? 'python' : 'python3'; }
    }
    const args = [entry];
    const child = spawn(executable, args, {
      cwd: root,
      env: { ...process.env, ...env, EBOT_PROJECT_ID: project.id, PYTHONUNBUFFERED: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true
    });
    const record = { projectId: project.id, userId: project.user_id, name: project.name, runtime: project.runtime, child, startedAt: new Date().toISOString(), status: 'running' };
    this.processes.set(project.id, record);
    this.emit('status', this.publicRecord(record));
    const forward = (stream) => (chunk) => this.emit('log', { projectId: project.id, userId: project.user_id, stream, text: chunk.toString(), timestamp: new Date().toISOString() });
    child.stdout.on('data', forward('stdout'));
    child.stderr.on('data', forward('stderr'));
    child.on('error', (error) => this.emit('log', { projectId: project.id, userId: project.user_id, stream: 'stderr', text: error.message, timestamp: new Date().toISOString() }));
    child.on('close', (code, signal) => {
      record.status = 'stopped';
      record.exitCode = code;
      record.signal = signal;
      record.stoppedAt = new Date().toISOString();
      this.emit('status', this.publicRecord(record));
      this.emit('log', { projectId: project.id, userId: project.user_id, stream: 'system', text: `Process exited${code === null ? ` (${signal || 'unknown signal'})` : ` with code ${code}`}.`, timestamp: new Date().toISOString() });
    });
    return this.publicRecord(record);
  }

  stop(projectId, userId) {
    const record = this.processes.get(projectId);
    if (!record || record.userId !== userId || record.status !== 'running') return false;
    record.status = 'stopping';
    this.emit('status', this.publicRecord(record));
    record.child.kill('SIGTERM');
    const timer = setTimeout(() => {
      if (record.child.exitCode === null) record.child.kill('SIGKILL');
    }, 5000);
    timer.unref();
    return true;
  }

  writeInput(projectId, userId, text) {
    const record = this.processes.get(projectId);
    if (!record || record.userId !== userId || record.status !== 'running' || !record.child.stdin.writable) return false;
    record.child.stdin.write(String(text).slice(0, 4000) + '\n');
    return true;
  }

  list(userId) {
    return [...this.processes.values()].filter((record) => record.userId === userId).map((record) => this.publicRecord(record));
  }

  publicRecord(record) {
    return { projectId: record.projectId, name: record.name, runtime: record.runtime, status: record.status, pid: record.child.pid, startedAt: record.startedAt, exitCode: record.exitCode ?? null };
  }
}

module.exports = { RuntimeManager };
