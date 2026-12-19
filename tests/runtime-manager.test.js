const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { RuntimeManager } = require('../server/services/runtime-manager');

test('runs a JavaScript project as a local child process and streams output', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ebot-runtime-'));
  const runtime = new RuntimeManager(temp);
  const lines = [];
  runtime.on('log', (entry) => lines.push(entry.text));
  const project = { id: 'runtime-test-project', user_id: 'test-user', name: 'Runtime test', runtime: 'javascript', startup_file: 'index.js' };
  const result = await runtime.start({ project, files: [{ path: 'index.js', content: 'console.log("local-runtime-ok")' }], env: {} });
  assert.equal(result.status, 'running');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Runtime process did not exit in time')), 5000);
    const check = () => {
      if (lines.some((line) => line.includes('local-runtime-ok')) && runtime.processes.get(project.id)?.status === 'stopped') {
        clearTimeout(timer); resolve();
      }
    };
    runtime.on('log', check); runtime.on('status', check); check();
  });
  assert.ok(lines.some((line) => line.includes('local-runtime-ok')));
  await fs.rm(temp, { recursive: true, force: true });
});

test('runs a Python project locally when Python is installed', async (t) => {
  const { spawnSync } = require('node:child_process');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const check = spawnSync(python, ['--version'], { encoding: 'utf8' });
  if (check.error) return t.skip('Python is not installed in this test environment');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ebot-python-'));
  const runtime = new RuntimeManager(temp);
  const lines = [];
  runtime.on('log', (entry) => lines.push(entry.text));
  const project = { id: 'python-runtime-test', user_id: 'test-user', name: 'Python runtime test', runtime: 'python', startup_file: 'main.py' };
  await runtime.start({ project, files: [{ path: 'main.py', content: 'print("python-runtime-ok")' }], env: {} });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Python process did not exit in time')), 5000);
    const checkDone = () => {
      if (lines.some((line) => line.includes('python-runtime-ok')) && runtime.processes.get(project.id)?.status === 'stopped') {
        clearTimeout(timer); resolve();
      }
    };
    runtime.on('log', checkDone); runtime.on('status', checkDone); checkDone();
  });
  assert.ok(lines.some((line) => line.includes('python-runtime-ok')));
  await fs.rm(temp, { recursive: true, force: true });
});
