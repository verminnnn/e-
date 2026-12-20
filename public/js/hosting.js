import { api, requireSession, wireCommon, showToast } from './api.js';
await requireSession();
wireCommon();

const list = document.querySelector('#runtime-list');
const badge = document.querySelector('.topbar-right .connection-pill');

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function refresh() {
  try {
    const { processes, limits, runner, mode } = await api('/runtime');
    const connected = mode !== 'hosted' || Boolean(runner?.connected);
    if (badge) {
      badge.innerHTML = `<span class="pulse-dot"></span>${connected ? 'PC runner connected' : 'PC runner offline'}`;
      badge.classList.toggle('offline', !connected);
    }
    list.innerHTML = '';
    if (!connected) {
      list.innerHTML = '<div class="empty-state"><iconify-icon icon="lucide:monitor-off"></iconify-icon><b>Your PC runner is offline</b><p>Open Dashboard → Connect PC and start the runner on the computer that should host your bots.</p><a class="button primary small" href="/dashboard.html">Connect a PC</a></div>';
      return;
    }
    if (!processes.length) {
      list.innerHTML = '<div class="empty-state"><iconify-icon icon="lucide:monitor"></iconify-icon><b>No bots are running</b><p>Open a project in Studio and select Run locally. The process will start on your paired PC.</p><a class="button primary small" href="/dashboard.html">View projects</a></div>';
      return;
    }
    for (const process of processes) {
      const row = document.createElement('article');
      row.className = 'runtime-row';
      const started = process.startedAt ? new Date(process.startedAt).toLocaleTimeString() : '—';
      row.innerHTML = `<div class="runtime-row-main"><span class="project-icon"><iconify-icon icon="lucide:terminal"></iconify-icon></span><div><h3>${escapeHtml(process.name)}</h3><p>${process.runtime === 'python' ? 'Python' : 'Node.js'} · PID ${process.pid || '—'} · Started ${started}</p></div></div><div class="runtime-row-actions"><span class="status-label ${process.status === 'running' ? 'success' : 'neutral'}">${escapeHtml(process.status)}</span><button class="button danger-soft small" ${process.status !== 'running' ? 'disabled' : ''}>Stop</button><a class="button ghost small" href="/studio.html?id=${encodeURIComponent(process.projectId)}">Open</a></div>`;
      row.querySelector('button').addEventListener('click', async () => {
        try {
          await api(`/projects/${encodeURIComponent(process.projectId)}/stop`, { method: 'POST', body: '{}' });
          await refresh();
        } catch (error) { showToast(error.message); }
      });
      list.append(row);
    }
  } catch (error) {
    list.innerHTML = `<div class="empty-state"><b>Could not read the PC runtime</b><p>${escapeHtml(error.message)}</p></div>`;
  }
}

document.querySelector('#refresh-runtime').addEventListener('click', refresh);
await refresh();
setInterval(refresh, 8000);
