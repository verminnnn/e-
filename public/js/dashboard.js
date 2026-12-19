import { api, requireSession, wireCommon, showToast } from './api.js';
await requireSession(); wireCommon();
const grid = document.querySelector('#project-grid'); let projects = [];
const modal = document.querySelector('#new-project-modal');
function escapeHtml(value='') { return String(value).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function renderProjects() {
  const query = document.querySelector('#project-search').value.toLowerCase();
  const filtered = projects.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(query));
  grid.innerHTML = '';
  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state"><iconify-icon icon="lucide:folder-plus"></iconify-icon><b>${query ? 'No matching projects' : 'Your workspace is empty'}</b><p>${query ? 'Try a different search term.' : 'Create your first bot project and start building.'}</p>${query ? '' : '<button class="button primary small" id="empty-create"><iconify-icon icon="lucide:plus"></iconify-icon> Create project</button>'}</div>`;
    document.querySelector('#empty-create')?.addEventListener('click', () => modal.showModal()); return;
  }
  for (const project of filtered) {
    const card = document.createElement('a'); card.className = 'project-card'; card.href = `/studio.html?id=${encodeURIComponent(project.id)}`;
    const lang = project.runtime === 'python' ? 'python' : 'javascript';
    card.innerHTML = `<div class="project-card-top"><div class="project-kind"><span class="project-icon ${lang}"><iconify-icon icon="${lang === 'python' ? 'simple-icons:python' : 'lucide:braces'}"></iconify-icon></span><b>${escapeHtml(project.name)}</b></div><span class="project-state">${project.local_status === 'running' ? '<span class="pulse-dot"></span> Running' : 'Stopped'}</span></div><p class="project-desc">${escapeHtml(project.description || 'No description yet.')}</p><div class="project-meta"><span>${lang === 'python' ? 'Python' : 'Node.js'} · Updated ${new Date(project.updated_at).toLocaleDateString()}</span><span class="project-open">Open <iconify-icon icon="lucide:arrow-up-right"></iconify-icon></span></div>`;
    grid.append(card);
  }
}
async function load() {
  try {
    const [projectData, me, activity] = await Promise.all([api('/projects'), api('/me'), api('/activity')]);
    projects = projectData.projects; document.querySelector('#project-count').textContent = projects.length;
    document.querySelector('#running-count').textContent = projects.filter((p) => p.local_status === 'running').length;
    const name = me.profile?.display_name || me.user.metadata?.display_name || me.user.email?.split('@')[0] || 'there';
    document.querySelector('h1').innerHTML = `Good to see you, ${escapeHtml(name)}<span class="period">.</span>`;
    document.querySelector('#user-avatar').textContent = name.charAt(0).toUpperCase();
    renderProjects(); renderActivity(activity.events, projects);
  } catch (error) { grid.innerHTML = `<div class="empty-state"><b>Could not load your workspace</b><p>${escapeHtml(error.message)}</p></div>`; }
}
function renderActivity(events, list) {
  const el = document.querySelector('#activity-list'); el.innerHTML = '';
  if (!events.length) { el.innerHTML = '<div class="empty-inline">No activity yet. Create a project to get started.</div>'; return; }
  for (const event of events) {
    const project = list.find((p) => p.id === event.project_id);
    const title = event.event_type === 'project_created' ? 'Project created' : event.event_type === 'bot_started' ? 'Bot started locally' : event.event_type === 'bot_stopped' ? 'Bot stopped' : event.event_type;
    const row = document.createElement('div'); row.className = 'activity-item';
    row.innerHTML = `<span class="activity-icon"><iconify-icon icon="${event.event_type === 'bot_started' ? 'lucide:play' : event.event_type === 'bot_stopped' ? 'lucide:square' : 'lucide:folder-plus'}"></iconify-icon></span><div class="activity-copy"><b>${escapeHtml(title)}${project ? ` · ${escapeHtml(project.name)}` : ''}</b><small>${new Date(event.created_at).toLocaleString()}</small></div>`; el.append(row);
  }
}
document.querySelector('#new-project').addEventListener('click', () => modal.showModal());
document.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', () => modal.close()));
document.querySelector('#project-search').addEventListener('input', renderProjects);
document.querySelector('#create-project-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); const errorEl = document.querySelector('#create-error');
  try { const result = await api('/projects', { method: 'POST', body: JSON.stringify({ name: data.get('name'), description: data.get('description'), runtime: data.get('runtime'), integration: data.get('integration') }) }); modal.close(); form.reset(); showToast('Project created'); location.href = `/studio.html?id=${encodeURIComponent(result.project.id)}`; }
  catch (error) { errorEl.textContent = error.message; }
});
await load();
