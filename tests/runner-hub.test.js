const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { RunnerHub } = require('../server/services/runner-hub');

test('pairing keys are one-use and expose the device credential only on exchange', () => {
  const hub = new RunnerHub();
  const device = {
    userId: 'user-1',
    deviceId: 'device-1',
    deviceToken: 'a'.repeat(43),
    deviceName: 'Test PC'
  };
  const pairing = hub.createPairing(device);

  assert.equal(typeof pairing.code, 'string');
  assert.ok(pairing.code.length >= 32);
  assert.equal(pairing.expiresIn, 300);
  assert.equal(Object.hasOwn(pairing, 'deviceToken'), false);

  const redeemed = hub.consumePairing(pairing.code);
  assert.equal(redeemed.deviceId, device.deviceId);
  assert.equal(redeemed.deviceToken, device.deviceToken);
  assert.equal(redeemed.deviceName, device.deviceName);
  assert.equal(hub.consumePairing(pairing.code), null);
});

test('runner commands and status are scoped to the authenticated account', () => {
  const hub = new RunnerHub();
  let sent = null;
  const socket = {
    readyState: WebSocket.OPEN,
    send(value) { sent = JSON.parse(value); },
    close() { this.readyState = WebSocket.CLOSED; }
  };
  hub.attach('user-1', socket, 'Laptop', 'device-1');

  assert.equal(hub.isConnected('user-1'), true);
  assert.equal(hub.isConnected('user-2'), false);
  assert.equal(hub.sendToUser('user-1', { type: 'server_command', command: { type: 'run_project', projectId: 'project-1' } }), true);
  assert.equal(sent.command.type, 'run_project');
  assert.equal(hub.sendToUser('user-2', { type: 'server_command' }), false);

  hub.handleMessage('user-1', { type: 'status', projectId: 'project-1', status: 'running', runtime: 'javascript', name: 'Sample Bot' });
  assert.equal(hub.status('user-1', 'project-1').status, 'running');
  assert.equal(hub.status('user-2', 'project-1'), null);

  hub.handleMessage('user-1', { type: 'env_keys', projectId: 'project-1', keys: ['TOKEN', 'INVALID KEY', 'API_KEY'] });
  assert.deepEqual(hub.getEnvKeys('user-1', 'project-1'), ['TOKEN', 'API_KEY']);

  hub.disconnect('user-1');
  assert.equal(sent.type, 'runner_unpair');
  assert.equal(hub.isConnected('user-1'), false);
  assert.equal(hub.status('user-1', 'project-1').status, 'stopped');
});
