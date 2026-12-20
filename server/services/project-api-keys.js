const { createHash, randomBytes } = require('node:crypto');

const TOKEN_PREFIX = 'ebot_';
const TOKEN_PATTERN = /^ebot_[A-Za-z0-9_-]{40,60}$/;

function createProjectApiToken() {
  return TOKEN_PREFIX + randomBytes(32).toString('base64url');
}

function hashProjectApiToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function isProjectApiToken(token) {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

module.exports = { createProjectApiToken, hashProjectApiToken, isProjectApiToken };
