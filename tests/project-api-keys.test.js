const test = require('node:test');
const assert = require('node:assert/strict');
const { createProjectApiToken, hashProjectApiToken, isProjectApiToken } = require('../server/services/project-api-keys');

test('project API tokens are unique, well-shaped bearer credentials', () => {
  const first = createProjectApiToken();
  const second = createProjectApiToken();
  assert.match(first, /^ebot_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.equal(isProjectApiToken(first), true);
  assert.equal(isProjectApiToken('ebot_short'), false);
  assert.equal(isProjectApiToken('not-a-token'), false);
});

test('the same project API token always produces the same SHA-256 digest', () => {
  const token = createProjectApiToken();
  assert.equal(hashProjectApiToken(token), hashProjectApiToken(token));
  assert.match(hashProjectApiToken(token), /^[a-f0-9]{64}$/);
  assert.notEqual(hashProjectApiToken(token), token);
});
