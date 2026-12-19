const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { safeProjectPath, resolveInside } = require('../server/utils/paths');

test('accepts nested relative paths', () => assert.equal(safeProjectPath('src/commands/ping.js'), 'src/commands/ping.js'));
test('normalizes Windows separators', () => assert.equal(safeProjectPath('src\\main.py'), 'src/main.py'));
test('rejects traversal paths', () => assert.throws(() => safeProjectPath('../secrets.txt')));
test('rejects absolute paths', () => assert.throws(() => safeProjectPath('/etc/passwd')));
test('rejects local environment files from synced project files', () => assert.throws(() => safeProjectPath('.env.local')));
test('resolves file paths inside the project workspace', () => {
  const root = path.resolve('/tmp/ebot-test');
  assert.equal(resolveInside(root, 'main.js'), path.join(root, 'main.js'));
});

const { projectTemplate } = require('../server/services/templates');
test('creates a Discord JavaScript starter that replies to server messages', () => {
  const template = projectTemplate('javascript', 'discord');
  assert.equal(template.startupFile, 'index.js');
  assert.ok(template.files.find((file) => file.path === 'package.json').content.includes('discord.js'));
  assert.ok(template.files.find((file) => file.path === 'index.js').content.includes("message.reply('Pong!')"));
});
test('creates a Discord Python starter with a requirements file', () => {
  const template = projectTemplate('python', 'discord');
  assert.equal(template.startupFile, 'main.py');
  assert.ok(template.files.find((file) => file.path === 'requirements.txt').content.includes('discord.py'));
  assert.ok(template.files.find((file) => file.path === 'main.py').content.includes('client.run(token)'));
});
