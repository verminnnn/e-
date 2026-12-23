const grid = document.querySelector('#project-grid');
const modal = document.querySelector('#new-project-modal');
const createForm = document.querySelector('#create-project-form');
const createError = document.querySelector('#create-error');
const activityList = document.querySelector('#activity-list');
let projects = [];
let api = null;
let showToast = (message) => console.warn(message);

function openNewProject() {
  if (!modal) return;
  if (!modal.open) modal.showModal();
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function setSectionError(element, title, message) {
  if (!element) return;
  element.innerHTML = '';
  const state = document.createElement('div');
  state.className = 'empty-state';
  const heading = document.createElement('b');
  heading.textContent = title;
  const detail = document.createElement('p');
  detail.textContent = message;
  state.append(heading, detail);
  element.append(state);
}

function renderProjects() {
  if (!grid) return;
  const search = document.querySelector('#project-search');
  const query = (search?.value || '').toLowerCase();
  const filtered = projects.filter((project) =>
    (project.name + ' ' + (project.description || '')).toLowerCase().includes(query)
  );

  grid.innerHTML = '';
  if (!filtered.length) {
    const state = document.createElement('div');
    state.className = 'empty-state';
    const icon = document.createElement('iconify-icon');
    icon.setAttribute('icon', 'lucide:folder-plus');
    const heading = document.createElement('b');
    heading.textContent = query ? 'No matching projects' : 'Your workspace is empty';
    const detail = document.createElement('p');
    detail.textContent = query ? 'Try a different search term.' : 'Create your first bot project and start building.';
    state.append(icon, heading, detail);
    if (!query) {
      const button = document.createElement('button');
      button.className = 'button primary small';
      button.type = 'button';
      button.textContent = 'Create project';
      button.addEventListener('click', openNewProject);
      state.append(button);
    }
    grid.append(state);
    return;
  }

  for (const project of filtered) {
    const card = document.createElement('a');
    card.className = 'project-card';
    card.href = '/studio.html?id=' + encodeURIComponent(project.id);

    const top = document.createElement('div');
    top.className = 'project-card-top';
    const kind = document.createElement('div');
    kind.className = 'project-kind';
    const iconWrap = document.createElement('span');
    const language = project.runtime === 'python' ? 'python' : 'javascript';
    iconWrap.className = 'project-icon ' + language;
    const icon = document.createElement('iconify-icon');
    icon.setAttribute('icon', language === 'python' ? 'simple-icons:python' : 'lucide:braces');
    iconWrap.append(icon);
    const name = document.createElement('b');
    name.textContent = project.name;
    kind.append(iconWrap, name);

    const status = document.createElement('span');
    status.className = 'project-state';
    const isOnline = project.api_status === 'online';
    status.textContent = isOnline ? 'Online' : 'Offline';
    if (isOnline) {
      const dot = document.createElement('span');
      dot.className = 'pulse-dot';
      status.prepend(dot);
    }
    top.append(kind, status);

    const description = document.createElement('p');
    description.className = 'project-desc';
    description.textContent = project.description || 'No description yet.';

    const meta = document.createElement('div');
    meta.className = 'project-meta';
    const updated = document.createElement('span');
    updated.textContent = (language === 'python' ? 'Python' : 'Node.js') +
      ' · Updated ' + (project.updated_at ? new Date(project.updated_at).toLocaleDateString() : '—');
    const open = document.createElement('span');
    open.className = 'project-open';
    open.textContent = 'Open ↗';
    meta.append(updated, open);
    card.append(top, description, meta);
    grid.append(card);
  }
}

function renderActivity(events, sourceProjects) {
  if (!activityList) return;
  activityList.innerHTML = '';
  if (!events || !events.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-inline';
    empty.textContent = 'No activity yet. Create a project to get started.';
    activityList.append(empty);
    return;
  }

  for (const event of events) {
    const project = sourceProjects.find((item) => item.id === event.project_id);
    const title = event.event_type === 'project_created'
      ? 'Project created'
      : event.event_type === 'bot_started'
        ? 'Bot connected to API'
        : event.event_type === 'bot_stopped'
          ? 'Bot disconnected'
          : event.event_type.replaceAll('_', ' ');

    const row = document.createElement('div');
    row.className = 'activity-item';
    const iconWrap = document.createElement('span');
    iconWrap.className = 'activity-icon';
    const icon = document.createElement('iconify-icon');
    icon.setAttribute('icon', event.event_type === 'bot_started'
      ? 'lucide:play'
      : event.event_type === 'bot_stopped'
        ? 'lucide:square'
        : 'lucide:folder-plus');
    iconWrap.append(icon);

    const copy = document.createElement('div');
    copy.className = 'activity-copy';
    const heading = document.createElement('b');
    heading.textContent = title + (project ? ' · ' + project.name : '');
    const when = document.createElement('small');
    when.textContent = event.created_at ? new Date(event.created_at).toLocaleString() : '';
    copy.append(heading, when);
    row.append(iconWrap, copy);
    activityList.append(row);
  }
}

async function loadDashboard() {
  const results = await Promise.allSettled([
    api('/projects'),
    api('/me'),
    api('/activity')
  ]);

  const projectResult = results[0];
  const meResult = results[1];
  const activityResult = results[2];

  if (projectResult.status === 'fulfilled') {
    projects = Array.isArray(projectResult.value.projects) ? projectResult.value.projects : [];
    document.querySelector('#project-count').textContent = String(projects.length);
    document.querySelector('#running-count').textContent =
      String(projects.filter((project) => project.api_status === 'online').length);
    renderProjects();
  } else {
    document.querySelector('#project-count').textContent = '—';
    setSectionError(grid, 'Could not load your projects', projectResult.reason?.message || 'The project API request failed.');
  }

  if (meResult.status === 'fulfilled') {
    const me = meResult.value;
    const name = me.profile?.display_name
      || me.user?.metadata?.display_name
      || me.user?.email?.split('@')[0]
      || 'there';
    const heading = document.querySelector('.page-heading h1');
    if (heading) heading.innerHTML = escapeHtml(name) + "'s workspace<span class=\"period\">.</span>";
    const avatar = document.querySelector('#user-avatar');
    if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
  }

  if (activityResult.status === 'fulfilled') {
    renderActivity(activityResult.value.events || [], projects);
  } else {
    setSectionError(activityList, 'Could not load activity', activityResult.reason?.message || 'The activity request failed.');
  }
}

function bindPageEvents() {
  document.querySelector('#new-project')?.addEventListener('click', openNewProject);
  document.querySelectorAll('[data-close-modal]').forEach((button) => {
    button.addEventListener('click', () => modal?.close());
  });
  document.querySelector('#project-search')?.addEventListener('input', renderProjects);

  createForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!api) {
      createError.textContent = 'The dashboard connection has not finished loading. Refresh the page and try again.';
      return;
    }

    const formData = new FormData(createForm);
    const submitButton = createForm.querySelector('button[type="submit"]');
    const originalText = submitButton?.textContent || 'Create project';
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = 'Creating…';
    }
    createError.textContent = '';

    try {
      const result = await api('/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: formData.get('name'),
          description: formData.get('description'),
          runtime: formData.get('runtime'),
          integration: formData.get('integration')
        })
      });
      if (!result.project?.id) throw new Error('The server did not return the new project.');
      modal.close();
      createForm.reset();
      showToast('Project created');
      location.href = '/studio.html?id=' + encodeURIComponent(result.project.id);
    } catch (error) {
      createError.textContent = error.message || 'Could not create the project.';
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = originalText;
      }
    }
  });

}

async function boot() {
  bindPageEvents();

  try {
    const helpers = await import('./api.js');
    api = helpers.api;
    showToast = helpers.showToast;

    const session = await helpers.requireSession();
    if (!session) return;
    helpers.wireCommon();

    await loadDashboard();
  } catch (error) {
    setSectionError(
      grid,
      'Dashboard could not connect',
      error?.message || 'The dashboard failed to initialize. Check your connection and refresh.'
    );
    setSectionError(
      activityList,
      'Activity unavailable',
      'The dashboard connection did not finish loading.'
    );
    document.querySelector('#project-count').textContent = '—';
    document.querySelector('#running-count').textContent = '—';
    console.error('e&Bot dashboard startup failed:', error);
  }
}

boot();
