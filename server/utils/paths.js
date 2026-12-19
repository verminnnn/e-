const path = require('node:path');

function safeProjectPath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new Error('A file path is required.');
  }
  const normalized = relativePath.replace(/\\/g, '/').trim();
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error('Absolute paths are not allowed.');
  }
  const segments = normalized.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..' || part.startsWith('.env'))) {
    throw new Error('This file path is not allowed.');
  }
  if (normalized.length > 240 || segments.some((part) => part.length > 100)) {
    throw new Error('File path is too long.');
  }
  return segments.join('/');
}

function resolveInside(root, relativePath) {
  const safe = safeProjectPath(relativePath);
  const base = path.resolve(root);
  const target = path.resolve(base, safe);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('File path escapes the project directory.');
  }
  return target;
}

module.exports = { safeProjectPath, resolveInside };
