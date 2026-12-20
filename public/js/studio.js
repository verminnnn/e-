import { api, requireSession, wireCommon, showToast } from './api.js';

await requireSession();
wireCommon();

const projectId = new URLSearchParams(location.search).get('id');
const $ = (selector) => document.querySelector(selector);
let project = null;
let files = [];
let activePath = null;
let editor = null;
let dirty = false;
let activeApiKey = null;
let apiTokenCreatedAt = null;
let knownLogIds = new Set();
let refreshBusy = false;

const output = $('#console-output');
const apiBaseUrl = location.origin + '/api/v1';

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function logLine(message, level, timestamp) {
  const line = document.createElement('div');
  line.className = 'console-line ' + (level === 'error' || level === 'warn' ? 'stderr' : '');
  const time = timestamp ? new Date(timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
  line.textContent = '[' + time + '] ' + String(message);
  output.append(line);
  output.scrollTop = output.scrollHeight;
}

function chatLine(role, message, timestamp) {
  const item = document.createElement('div');
  item.className = 'chat-message ' + role;
  const sender = document.createElement('span');
  sender.textContent = role === 'user' ? 'You' : role === 'bot' ? (project ? project.name : 'Bot') : 'e&Bot';
  const body = document.createElement('p');
  body.textContent = String(message);
  if (timestamp) {
    const time = document.createElement('small');
    time.textContent = new Date(timestamp).toLocaleTimeString();
    item.append(sender, body, time);
  } else {
    item.append(sender, body);
  }
  $('#chat-messages').append(item);
  $('#chat-messages').scrollTop = $('#chat-messages').scrollHeight;
}

function setDirty(value) {
  dirty = value;
  $('#dirty-dot').classList.toggle('visible', dirty);
  $('#save-indicator').textContent = dirty ? 'Unsaved changes' : 'All changes saved';
  $('#save-indicator').classList.toggle('dirty', dirty);
}

function languageFor(filePath) {
  const ext = filePath.split('.').pop().toLowerCase();
  return ({ py:'python', js:'javascript', mjs:'javascript', cjs:'javascript', json:'json', html:'html', css:'css', md:'markdown', txt:'plaintext', yml:'yaml', yaml:'yaml' })[ext] || 'plaintext';
}

function editorValue() {
  return editor ? editor.getValue() : $('#fallback-code').value;
}

function setEditorValue(value) {
  if (editor) editor.setValue(value);
  else $('#fallback-code').value = value;
}

function renderFiles() {
  const list = $('#file-list');
  list.innerHTML = '';
  for (const file of files) {
    const row = document.createElement('div');
    row.className = 'file-item' + (file.path === activePath ? ' active' : '');
    const icon = document.createElement('iconify-icon');
    icon.setAttribute('icon', file.path.endsWith('.py') ? 'simple-icons:python' : file.path.endsWith('.json') ? 'lucide:braces' : 'lucide:file-code');
    const name = document.createElement('span');
    name.textContent = file.path;
    const remove = document.createElement('button');
    remove.className = 'file-delete';
    remove.title = 'Delete file';
    remove.type = 'button';
    remove.innerHTML = '<iconify-icon icon="lucide:trash-2"></iconify-icon>';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      deleteFile(file.path);
    });
    row.append(icon, name, remove);
    row.addEventListener('click', () => openFile(file.path));
    list.append(row);
  }
}

async function loadEditor() {
  try {
    if (!window.require) throw new Error('Monaco did not load');
    window.require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs' } });
    await new Promise((resolve, reject) => window.require(['vs/editor/editor.main'], resolve, reject));
    editor = monaco.editor.create($('#monaco-editor'), {
      value: '',
      language: 'javascript',
      theme: document.body.classList.contains('light') ? 'vs' : 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      fontFamily: 'DM Mono, monospace',
      lineNumbers: 'on',
      scrollBeyondLastLine: false,
      tabSize: 2,
      padding: { top: 14 }
    });
    editor.onDidChangeModelContent(() => setDirty(true));
  } catch {
    $('#monaco-editor').classList.add('hidden');
    $('#editor-fallback').classList.remove('hidden');
    $('#fallback-code').addEventListener('input', () => setDirty(true));
  }
}

function openFile(filePath) {
  const file = files.find((item) => item.path === filePath);
  if (!file) return;
  if (dirty && !confirm('Discard unsaved changes and switch files?')) return;
  activePath = filePath;
  $('#active-file-name').textContent = filePath;
  $('#language-label').textContent = languageFor(filePath).toUpperCase();
  if (editor) monaco.editor.setModelLanguage(editor.getModel(), languageFor(filePath));
  setEditorValue(file.content);
  setDirty(false);
  renderFiles();
}

async function saveCurrent() {
  if (!activePath) return;
  const content = editorValue();
  await api('/projects/' + encodeURIComponent(projectId) + '/file', {
    method: 'PUT',
    body: JSON.stringify({ path: activePath, content })
  });
  const file = files.find((item) => item.path === activePath);
  if (file) file.content = content;
  setDirty(false);
  showToast('File saved');
}

async function deleteFile(filePath) {
  if (filePath === project.startup_file) return showToast('Change the startup file before deleting it.');
  if (!confirm('Delete ' + filePath + '?')) return;
  try {
    await api('/projects/' + encodeURIComponent(projectId) + '/file', {
      method: 'DELETE',
      body: JSON.stringify({ path: filePath })
    });
    files = files.filter((item) => item.path !== filePath);
    if (activePath === filePath) {
      activePath = null;
      setDirty(false);
      if (files.length) openFile(files[0].path);
      else {
        setEditorValue('');
        $('#active-file-name').textContent = 'No file selected';
      }
    }
    renderFiles();
    showToast('File deleted');
  } catch (error) {
    showToast(error.message);
  }
}

async function loadProject() {
  if (!projectId) {
    location.replace('/dashboard.html');
    return;
  }
  const result = await api('/projects/' + encodeURIComponent(projectId));
  project = result.project;
  files = result.files || [];
  $('#studio-project-name').textContent = project.name;
  $('#tree-project-name').textContent = project.name.toUpperCase();
  $('#runtime-value').textContent = project.runtime === 'python' ? 'Python' : 'Node.js';
  $('#startup-file').value = project.startup_file;
  await loadEditor();
  if (files.length) {
    const preferred = files.some((file) => file.path === project.startup_file) ? project.startup_file : files[0].path;
    openFile(preferred);
  }
  await loadApiInfo();
  await refreshApiUpdates();
}

async function loadApiInfo() {
  const result = await api('/projects/' + encodeURIComponent(projectId) + '/api');
  activeApiKey = result.key || null;
  apiTokenCreatedAt = activeApiKey ? activeApiKey.created_at : null;
  $('#api-url-value').textContent = apiBaseUrl;
  $('#api-key-summary').textContent = activeApiKey
    ? activeApiKey.token_prefix + '••••••••••••'
    : 'No token generated';
  $('#create-api-key').textContent = activeApiKey ? 'Regenerate API token' : 'Generate API token';
  $('#revoke-api-key').disabled = !activeApiKey;
  if (result.status) setApiStatus(result.status);
}

function setApiStatus(status) {
  const online = status && status.status === 'online'
    && status.heartbeat_at
    && Date.now() - new Date(status.heartbeat_at).getTime() < 45000;
  $('#api-status').textContent = online ? 'Online' : 'Offline';
  $('#api-status').className = 'status-label ' + (online ? 'success' : 'neutral');
  $('#process-status').textContent = online ? 'Online' : 'Offline';
  $('#process-status').className = 'status-label ' + (online ? 'success' : 'neutral');
  if (status && status.heartbeat_at) {
    $('#api-heartbeat').textContent = 'Last heartbeat ' + new Date(status.heartbeat_at).toLocaleTimeString();
  } else {
    $('#api-heartbeat').textContent = 'No heartbeat yet';
  }
}

function renderUpdates(result) {
  const status = result.status || { status: 'offline' };
  setApiStatus(status);
  const logs = result.logs || [];
  for (const log of logs) {
    knownLogIds.add(log.id);
  }

  output.innerHTML = '';
  if (!logs.length) {
    const welcome = document.createElement('div');
    welcome.className = 'console-welcome';
    welcome.textContent = 'No API logs received yet. Start your bot script on your PC to see activity here.';
    output.append(welcome);
  } else {
    for (const log of logs) {
      logLine(log.message, log.level, log.created_at);
    }
  }

  const chat = $('#chat-messages');
  const chatLogs = logs.filter((log) => log.kind === 'chat');
  if (!chatLogs.length) {
    chat.innerHTML = '<div class="chat-message system"><span>e&Bot</span><p>Messages and replies from your bot will appear here.</p></div>';
  } else {
    chat.innerHTML = '';
    for (const log of chatLogs) {
      chatLine(log.direction === 'system' ? 'user' : 'bot', log.message, log.created_at);
    }
  }
}

async function refreshApiUpdates() {
  if (refreshBusy) return;
  refreshBusy = true;
  try {
    const result = await api('/projects/' + encodeURIComponent(projectId) + '/api/updates');
    renderUpdates(result);
  } catch (error) {
    $('#api-heartbeat').textContent = 'Could not refresh API status';
  } finally {
    refreshBusy = false;
  }
}

$('#save-file').addEventListener('click', () => saveCurrent().catch((error) => showToast(error.message)));
$('#add-file').addEventListener('click', () => $('#file-modal').showModal());
$('#new-file-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const filePath = new FormData(form).get('path').trim();
  try {
    const result = await api('/projects/' + encodeURIComponent(projectId) + '/files', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, content: '' })
    });
    files.push(result.file);
    $('#file-modal').close();
    form.reset();
    openFile(filePath);
    showToast('File created');
  } catch (error) {
    $('#file-error').textContent = error.message;
  }
});

$('#save-startup').addEventListener('click', async () => {
  try {
    if (dirty) await saveCurrent();
    const startup = $('#startup-file').value.trim();
    if (!startup || !files.some((file) => file.path === startup)) {
      throw new Error('Choose a startup file that exists in this project.');
    }
    await api('/projects/' + encodeURIComponent(projectId), {
      method: 'PATCH',
      body: JSON.stringify({ startup_file: startup })
    });
    project.startup_file = startup;
    showToast('Startup file saved');
  } catch (error) {
    showToast(error.message);
  }
});

$('#refresh-files').addEventListener('click', async () => {
  try {
    const result = await api('/projects/' + encodeURIComponent(projectId));
    files = result.files || [];
    renderFiles();
    showToast('File list refreshed');
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelectorAll('[data-console-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    const showChat = button.dataset.consoleTab === 'chat';
    document.querySelectorAll('[data-console-tab]').forEach((tab) => tab.classList.toggle('active', tab === button));
    $('#console-output').classList.toggle('hidden', showChat);
    $('#chat-panel').classList.toggle('hidden', !showChat);
    if (showChat) $('#chat-input').focus();
  });
});

async function sendChatMessage(raw) {
  const message = String(raw || '').trim();
  if (!message) return;
  try {
    await api('/projects/' + encodeURIComponent(projectId) + '/api/commands', {
      method: 'POST',
      body: JSON.stringify({ message })
    });
    chatLine('user', message);
  } catch (error) {
    chatLine('system', error.message);
    showToast(error.message);
  }
}

$('#chat-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#chat-input');
  const message = input.value;
  input.value = '';
  await sendChatMessage(message);
});
document.querySelectorAll('[data-chat-command]').forEach((button) => {
  button.addEventListener('click', () => sendChatMessage(button.dataset.chatCommand));
});

$('#copy-api-url').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(apiBaseUrl);
    showToast('API URL copied');
  } catch {
    showToast('Select and copy the API URL manually.');
  }
});

$('#create-api-key').addEventListener('click', async () => {
  if (activeApiKey && !confirm('Regenerating the token immediately invalidates the existing token. Continue?')) return;
  try {
    const result = await api('/projects/' + encodeURIComponent(projectId) + '/api/key', {
      method: 'POST',
      body: '{}'
    });
    activeApiKey = result.key;
    $('#api-key-summary').textContent = result.key.token_prefix + '••••••••••••';
    $('#create-api-key').textContent = 'Regenerate API token';
    $('#revoke-api-key').disabled = false;
    $('#api-token-value').value = result.token;
    $('#api-token-modal').showModal();
    showToast('API token generated. Copy it now.');
  } catch (error) {
    showToast(error.message);
  }
});

$('#copy-api-token').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#api-token-value').value);
    showToast('Token copied');
  } catch {
    showToast('Select and copy the token manually.');
  }
});

$('#revoke-api-key').addEventListener('click', async () => {
  if (!activeApiKey || !confirm('Revoke this API token? Any bot using it will lose access immediately.')) return;
  try {
    await api('/projects/' + encodeURIComponent(projectId) + '/api/key', { method: 'DELETE', body: '{}' });
    activeApiKey = null;
    $('#api-key-summary').textContent = 'No token generated';
    $('#create-api-key').textContent = 'Generate API token';
    $('#revoke-api-key').disabled = true;
    showToast('API token revoked');
    await loadApiInfo();
  } catch (error) {
    showToast(error.message);
  }
});

$('#api-token-modal').addEventListener('close', () => {
  $('#api-token-value').value = '';
});

$('#clear-console').addEventListener('click', () => {
  output.innerHTML = '';
  knownLogIds.clear();
});

document.querySelectorAll('[data-close-modal]').forEach((button) => {
  button.addEventListener('click', () => button.closest('dialog').close());
});

window.addEventListener('beforeunload', (event) => {
  if (dirty) {
    event.preventDefault();
    event.returnValue = '';
  }
});

try {
  await loadProject();
  window.setInterval(refreshApiUpdates, 3000);
} catch (error) {
  logLine(error.message, 'error');
  $('#studio-project-name').textContent = 'Project unavailable';
  showToast(error.message);
}
