const { randomBytes } = require('node:crypto');
const { EventEmitter } = require('node:events');
const WebSocket = require('ws');

class RunnerHub extends EventEmitter {
  constructor() {
    super();
    this.pairings = new Map();
    this.runners = new Map();
    this.statuses = new Map();
    this.envKeys = new Map();
  }

  createPairing({ userId, deviceId, deviceToken, deviceName }) {
    this.cleanupPairings();
    const code = randomBytes(24).toString('base64url');
    this.pairings.set(code, {
      userId, deviceId, deviceToken,
      deviceName: String(deviceName || 'PC Runner').slice(0, 80),
      expiresAt: Date.now() + 5 * 60 * 1000
    });
    return { code, expiresIn: 300 };
  }

  cleanupPairings() {
    const now = Date.now();
    for (const [code, pairing] of this.pairings) {
      if (pairing.expiresAt <= now) this.pairings.delete(code);
    }
  }

  consumePairing(code) {
    this.cleanupPairings();
    const pairing = this.pairings.get(String(code || ''));
    if (!pairing) return null;
    this.pairings.delete(String(code));
    return {
      deviceId: pairing.deviceId,
      deviceToken: pairing.deviceToken,
      deviceName: pairing.deviceName
    };
  }

  attach(userId, ws, deviceName, deviceId) {
    const previous = this.runners.get(userId);
    if (previous && previous.ws !== ws && previous.ws.readyState === WebSocket.OPEN) {
      previous.ws.send(JSON.stringify({ type: 'runner_unpair' }));
      previous.ws.close(4409, 'A newer runner connected to this account');
    }
    const runner = {
      ws, userId, deviceId,
      deviceName: String(deviceName || 'My PC').slice(0, 80),
      connectedAt: new Date().toISOString(),
      lastSeen: Date.now()
    };
    this.runners.set(userId, runner);
    ws._ebotRunnerUserId = userId;
    ws._ebotRunnerDeviceId = deviceId;
    this.emit('event', { userId, type: 'runner_connection', connected: true, deviceName: runner.deviceName });
    return runner;
  }

  detach(userId, ws) {
    const current = this.runners.get(userId);
    if (!current || current.ws !== ws) return;
    this.runners.delete(userId);
    this.emit('event', { userId, type: 'runner_connection', connected: false, deviceName: current.deviceName });
  }

  disconnect(userId) {
    const runner = this.runners.get(userId);
    if (!runner) return false;
    if (runner.ws.readyState === WebSocket.OPEN) {
      runner.ws.send(JSON.stringify({ type: 'runner_unpair' }));
      runner.ws.close(4001, 'Runner disconnected by account owner');
    }
    this.runners.delete(userId);
    const prefix = `${userId}:`;
    for (const [key, record] of this.statuses) {
      if (!key.startsWith(prefix)) continue;
      this.statuses.set(key, { ...record, status: 'stopped', exitCode: null });
      this.emit('event', { userId, type: 'status', ...this.statuses.get(key) });
    }
    this.emit('event', { userId, type: 'runner_connection', connected: false, deviceName: runner.deviceName });
    return true;
  }

  touch(userId, ws) {
    const runner = this.runners.get(userId);
    if (runner && runner.ws === ws) runner.lastSeen = Date.now();
  }

  isConnected(userId) {
    const runner = this.runners.get(userId);
    return Boolean(runner && runner.ws.readyState === WebSocket.OPEN);
  }

  device(userId) {
    const runner = this.runners.get(userId);
    return runner
      ? { connected: this.isConnected(userId), name: runner.deviceName, connectedAt: runner.connectedAt, lastSeenAt: new Date(runner.lastSeen).toISOString() }
      : { connected: false, name: null };
  }

  sendToUser(userId, payload) {
    const runner = this.runners.get(userId);
    if (!runner || runner.ws.readyState !== WebSocket.OPEN) return false;
    runner.ws.send(JSON.stringify(payload));
    return true;
  }

  handleMessage(userId, payload) {
    const runner = this.runners.get(userId);
    if (runner) runner.lastSeen = Date.now();
    if (!payload || typeof payload !== 'object') return;

    if (payload.type === 'log') {
      if (typeof payload.projectId !== 'string' || typeof payload.text !== 'string') return;
      this.emit('event', {
        userId, type: 'log', projectId: payload.projectId,
        stream: ['stderr', 'stdout', 'system'].includes(payload.stream) ? payload.stream : 'stdout',
        text: payload.text.slice(0, 12000), timestamp: new Date().toISOString()
      });
      return;
    }

    if (payload.type === 'status') {
      if (typeof payload.projectId !== 'string' || !['running', 'stopped', 'stopping'].includes(payload.status)) return;
      const key = `${userId}:${payload.projectId}`;
      const record = {
        projectId: payload.projectId, status: payload.status,
        runtime: payload.runtime === 'python' ? 'python' : 'javascript',
        name: String(payload.name || 'Bot').slice(0, 100),
        pid: Number.isInteger(payload.pid) ? payload.pid : null,
        startedAt: payload.startedAt || null,
        exitCode: Number.isInteger(payload.exitCode) ? payload.exitCode : null
      };
      this.statuses.set(key, record);
      this.emit('event', { userId, type: 'status', ...record });
      return;
    }

    if (payload.type === 'env_keys') {
      if (typeof payload.projectId !== 'string' || !Array.isArray(payload.keys)) return;
      const keys = payload.keys.filter((key) => typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)).slice(0, 100);
      this.envKeys.set(`${userId}:${payload.projectId}`, keys);
      this.emit('event', { userId, type: 'env_keys', projectId: payload.projectId, keys });
    }
  }

  listStatuses(userId) {
    const prefix = `${userId}:`;
    return [...this.statuses.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => ({ ...value }));
  }

  status(userId, projectId) {
    return this.statuses.get(`${userId}:${projectId}`) || null;
  }

  getEnvKeys(userId, projectId) {
    return this.envKeys.get(`${userId}:${projectId}`) || [];
  }
}

module.exports = { RunnerHub };
