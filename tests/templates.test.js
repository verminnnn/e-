const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { projectTemplate } = require('../server/services/templates');

test('JavaScript starter uses the project API and has a parseable local entry file', () => {
  const template = projectTemplate('javascript');
  const main = template.files.find((file) => file.path === 'index.js');
  const helper = template.files.find((file) => file.path === 'ebot-client.js');
  assert.ok(main.content.includes('EBOT_API_TOKEN'));
  assert.ok(main.content.includes('api.heartbeat'));
  assert.ok(main.content.includes('api.commands'));
  assert.ok(helper.content.includes('Authorization: "Bearer "'));
  assert.doesNotThrow(() => new vm.Script(main.content));
  assert.doesNotThrow(() => new vm.Script(helper.content));
});

test('Python starter uses the project API instead of process stdin chat', () => {
  const template = projectTemplate('python');
  const main = template.files.find((file) => file.path === 'main.py');
  const helper = template.files.find((file) => file.path === 'ebot_client.py');
  assert.ok(main.content.includes('EBOT_API_TOKEN'));
  assert.ok(main.content.includes('api.heartbeat'));
  assert.ok(main.content.includes('api.commands'));
  assert.ok(helper.content.includes('Authorization'));
  assert.ok(!main.content.includes('sys.stdin'));
});

test('Discord starter also communicates with the project API', () => {
  const jsTemplate = projectTemplate('javascript', 'discord');
  const pyTemplate = projectTemplate('python', 'discord');
  assert.ok(jsTemplate.files.find((file) => file.path === 'index.js').content.includes('EBotClient'));
  assert.ok(pyTemplate.files.find((file) => file.path === 'main.py').content.includes('EBotClient'));
  const jsMain = jsTemplate.files.find((file) => file.path === 'index.js').content;
  assert.doesNotThrow(() => new vm.Script(jsMain));
});
