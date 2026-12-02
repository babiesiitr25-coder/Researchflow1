  quickFilter: 'All',
const state = {
  user: null,
  workspace: null,
  workspaces: [],
  csrf: null,
  aiEnabled: false,
  authMode: 'login',
  data: { tasks: [], notes: [], files: [], activities: [], members: [], maxSeats: 10 },
  page: 'overview',
  filter: 'All',
  phaseFilter: 'All',
  quickFilter: 'All',
  search: '',
  libSearch: '',
  libStatusFilter: 'All',
  libPhaseFilter: 'All',
  libView: 'list',
  selectedFiles: [],
  activeReviewFileId: null,
  comparisonPapers: null,
  messages: [],
  pendingActions: [],
  busy: false
};

const $ = id => document.getElementById(id);
const esc = value =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function setBusy(b) {
  state.busy = b;
  document.querySelectorAll('button, input, select, textarea').forEach(el => {
    if (el.dataset.keepActive) return;
    el.disabled = b;
  });
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.csrf) headers['X-CSRF-Token'] = state.csrf;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function notify(msg, type = 'info') {
  const c = $('notificationContainer') || document.body;
  const el = document.createElement('div');
  el.className = `notification notification-${type}`;
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function priorityPill(p) {
  const cls = p === 'High' ? 'badge-high' : p === 'Medium' ? 'badge-med' : 'badge-low';
  return `<span class="badge ${cls}">${esc(p || 'Low')}</span>`;
}

function statusPill(s) {
  const cls = s === 'Done' ? 'badge-done' : s === 'Blocked' ? 'badge-blocked' : s === 'In progress' ? 'badge-prog' : 'badge-todo';
  return `<span class="badge ${cls}">${esc(s || 'To do')}</span>`;
}

function recordLink(type, id) {
  if (type === 'file') {
    const f = state.data.files.find(x => x.id === id);
    return f ? `<a href="#file-${id}" onclick="event.preventDefault(); navigateTo('literature', ${id})" class="record-link">📄 ${esc(f.title)}</a>` : '';
  }
  return '';
}

function relatedNotes(key, val) {
  return state.data.notes.filter(n => n[key] === val || (Array.isArray(n[key]) && n[key].includes(val)));
}

function getDueStatus(dateStr, status) {
  if (!dateStr || status === 'Done') return '';
  const today = new Date();
  today.setHours(0,0,0,0);
  const due = new Date(dateStr + 'T00:00:00');
  const diffDays = Math.ceil((due - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'overdue';
  if (diffDays === 0) return 'due-today';
  if (diffDays <= 3) return 'due-soon';
  return '';
}

function formatDueDateBadge(dateStr, status) {
  if (!dateStr) return '<span class="text-muted">No date</span>';
  const ds = getDueStatus(dateStr, status);
  if (ds === 'overdue') return `<span class="date-overdue">⚠️ Overdue: ${esc(dateStr)}</span>`;
  if (ds === 'due-today') return `<span class="date-due-today">⏰ Due today: ${esc(dateStr)}</span>`;
  if (ds === 'due-soon') return `<span class="date-due-today">📅 Due soon: ${esc(dateStr)}</span>`;
  return `<span>📅 ${esc(dateStr)}</span>`;
}

function getDeadlineClusterBadge(dateStr, currentTaskId) {
  if (!dateStr) return '';
  const count = state.data.tasks.filter(t => t.due_date === dateStr && t.status !== 'Done').length;
  if (count > 1) {
    return `<span class="deadline-cluster" title="${count} tasks due on this date">🔥 ${count} due today</span>`;
  }
  return '';
}

function filteredTasks() {
  const q = (state.search || '').toLowerCase();
  return state.data.tasks.filter(t => {
    const matchStatus = state.filter === 'All' || t.status === state.filter;
    const matchPhase = state.phaseFilter === 'All' || String(t.phase_id) === String(state.phaseFilter);
    const matchSearch = !q || (t.title || '').toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) || (t.notes || '').toLowerCase().includes(q);

    let matchQuick = true;
    if (state.quickFilter === 'my') {
      matchQuick = state.user && (t.assignee_id === state.user.id || t.assigned_to === state.user.id);
    } else if (state.quickFilter === 'blocked') {
      matchQuick = t.status === 'Blocked';
    } else if (state.quickFilter === 'due') {
      if (t.status === 'Done' || !t.due_date) {
        matchQuick = false;
      } else {
        const today = new Date();
        today.setHours(0,0,0,0);
        const due = new Date(t.due_date + 'T00:00:00');
        const diffDays = Math.ceil((due - today) / (1000 * 60 * 60 * 24));
        matchQuick = diffDays <= 3;
      }
    }
    return matchStatus && matchPhase && matchSearch && matchQuick;
  });
}

function tasksPage() {
  const tasks = filteredTasks();
  const activeFilters = state.filter !== 'All' || state.phaseFilter !== 'All' || state.quickFilter !== 'All' || state.search !== '';

  return `
    <div class="page-header">
      <div>
        <h2>Task Board</h2>
        <p class="text-muted">Manage workflow, tracks, assignments, and blocker resolution.</p>
      </div>
      <button class="btn btn-primary" onclick="openTaskModal()">+ Create Task</button>
    </div>

    <!-- Quick Filter Chips -->
    <div class="quick-filters">
      <span class="text-muted" style="font-size:12px; font-weight:600; margin-right:4px;">Quick filters:</span>
      <button class="chip ${state.quickFilter === 'my' ? 'active' : ''}" onclick="setQuickFilter('my')">👤 My tasks</button>
      <button class="chip ${state.quickFilter === 'blocked' ? 'active' : ''}" onclick="setQuickFilter('blocked')">🚫 Blocked only</button>
      <button class="chip ${state.quickFilter === 'due' ? 'active' : ''}" onclick="setQuickFilter('due')">⏰ Due soon / Overdue</button>
      ${activeFilters ? `<button class="chip clear-chip" onclick="clearTaskFilters()">✕ Clear filters</button>` : ''}
    </div>

    <!-- Controls Bar -->
    <div class="controls-bar">
      <div class="search-box">
        <input type="text" placeholder="Search tasks..." value="${esc(state.search)}" oninput="state.search = this.value; render();">
      </div>
      <select onchange="state.filter = this.value; render();">
        <option value="All" ${state.filter === 'All' ? 'selected' : ''}>All Statuses</option>
        <option value="To do" ${state.filter === 'To do' ? 'selected' : ''}>To do</option>
        <option value="In progress" ${state.filter === 'In progress' ? 'selected' : ''}>In progress</option>
        <option value="Blocked" ${state.filter === 'Blocked' ? 'selected' : ''}>Blocked</option>
        <option value="Done" ${state.filter === 'Done' ? 'selected' : ''}>Done</option>
      </select>
      <select onchange="state.phaseFilter = this.value; render();">
        <option value="All" ${state.phaseFilter === 'All' ? 'selected' : ''}>All Phases</option>
        <option value="1" ${state.phaseFilter === '1' ? 'selected' : ''}>Phase 1</option>
        <option value="2" ${state.phaseFilter === '2' ? 'selected' : ''}>Phase 2</option>
        <option value="3" ${state.phaseFilter === '3' ? 'selected' : ''}>Phase 3</option>
      </select>
      <div class="view-toggle">
        <button class="btn-sm ${state.taskView === 'board' || !state.taskView ? 'active' : ''}" onclick="state.taskView = 'board'; render();">Board</button>
        <button class="btn-sm ${state.taskView === 'table' ? 'active' : ''}" onclick="state.taskView = 'table'; render();">Table</button>
        <button class="btn-sm ${state.taskView === 'schedule' ? 'active' : ''}" onclick="state.taskView = 'schedule'; render();">Schedule</button>
      </div>
    </div>

    ${state.taskView === 'table' ? renderTaskTable(tasks) : state.taskView === 'schedule' ? renderTaskSchedule(tasks) : renderTaskBoard(tasks)}
  `;
}

function setQuickFilter(f) {
  state.quickFilter = state.quickFilter === f ? 'All' : f;
  render();
}

function clearTaskFilters() {
  state.filter = 'All';
  state.phaseFilter = 'All';
  state.quickFilter = 'All';
  state.search = '';
  render();
}

function renderTaskBoard(tasks) {
  const cols = ['To do', 'In progress', 'Blocked', 'Done'];
  return `
    <div class="kanban-board">
      ${cols.map(status => {
        const colTasks = tasks.filter(t => t.status === status);
        return `
          <div class="kanban-col">
            <div class="kanban-header">
              <h4>${esc(status)} <span class="count">(${colTasks.length})</span></h4>
            </div>
            <div class="kanban-list">
              ${colTasks.map(t => renderKanbanCard(t)).join('')}
            </div>
            <button class="col-add-task-btn" onclick="openTaskModal('${esc(status)}')">+ Add task</button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderKanbanCard(t) {
  const notes = relatedNotes('task_id', t.id);
  const sourceFiles = (t.source_ids || []).map(id => recordLink('file', id)).filter(Boolean);
  const blockerSnippet = t.notes || t.description || 'Blocker reason needed';

  return `
    <div class="kanban-card" onclick="editTask(${t.id})">
      <div class="card-header">
        <span class="card-title">${esc(t.title)}</span>
        ${priorityPill(t.priority)}
      </div>

      ${t.status === 'Blocked' ? `
        <div class="blocker-banner">
          ⚠️ <strong>Blocker:</strong> ${esc(blockerSnippet.length > 60 ? blockerSnippet.slice(0,60) + '...' : blockerSnippet)}
        </div>
      ` : ''}

      <div class="card-meta">
        ${formatDueDateBadge(t.due_date, t.status)}
      </div>

      ${(sourceFiles.length > 0 || notes.length > 0) ? `
        <div class="card-links" style="margin-top:6px; font-size:11px;">
          ${sourceFiles.length > 0 ? `<div class="sources-list">${sourceFiles.join(', ')}</div>` : ''}
          ${notes.length > 0 ? `<div class="notes-count">📓 <a href="#notes" onclick="event.stopPropagation(); navigateTo('notes');">${notes.length} research note${notes.length > 1 ? 's' : ''}</a></div>` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function renderTaskTable(tasks) {
  return `
    <table class="data-table">
      <thead>
        <tr>
          <th>Title</th>
          <th>Status</th>
          <th>Priority</th>
          <th>Due Date</th>
          <th>Linked Records</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${tasks.map(t => {
          const notesCount = relatedNotes('task_id', t.id).length;
          const filesCount = (t.source_ids || []).length;
          const clusterBadge = getDeadlineClusterBadge(t.due_date, t.id);
          return `
            <tr>
              <td><strong>${esc(t.title)}</strong></td>
              <td>${statusPill(t.status)}</td>
              <td>${priorityPill(t.priority)}</td>
              <td>${formatDueDateBadge(t.due_date, t.status)} ${clusterBadge}</td>
              <td style="font-size:12px;">
                ${filesCount > 0 ? `📄 ${filesCount} file${filesCount > 1 ? 's' : ''} ` : ''}
                ${notesCount > 0 ? `📓 ${notesCount} note${notesCount > 1 ? 's' : ''}` : ''}
                ${filesCount === 0 && notesCount === 0 ? '<span class="text-muted">-</span>' : ''}
              </td>
              <td>
                <button class="btn-sm" onclick="editTask(${t.id})">Edit</button>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

function renderTaskSchedule(tasks) {
  return `
    <div class="schedule-view">
      <h3>Task Schedule & Deadlines</h3>
      <div class="schedule-list" style="margin-top:12px;">
        ${tasks.map(t => {
          const clusterBadge = getDeadlineClusterBadge(t.due_date, t.id);
          return `
            <div class="schedule-item" style="padding:10px; border-bottom:1px solid var(--line); display:flex; justify-content:space-between; align-items:center;">
              <div>
                <strong>${esc(t.title)}</strong> ${statusPill(t.status)} ${priorityPill(t.priority)}
              </div>
              <div>
                ${formatDueDateBadge(t.due_date, t.status)} ${clusterBadge}
                <button class="btn-sm" style="margin-left:8px;" onclick="editTask(${t.id})">Edit</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function openTaskModal(preselectedStatus = 'To do') {
  const modal = $('taskModal');
  if (modal) {
    modal.style.display = 'block';
    if ($('taskStatusSelect')) $('taskStatusSelect').value = preselectedStatus;
  } else {
    notify(`Create Task modal (Preselected status: ${preselectedStatus})`);
  }
}

function editTask(id) {
  const t = state.data.tasks.find(x => x.id === id);
  if (t) {
    notify(`Editing task: ${t.title}`);
  }
}

function navigateTo(pg, extra) {
  state.page = pg;
  if (extra) state.activeReviewFileId = extra;
  render();
}

function render() {
  const root = $('app') || document.body;
  if (state.page === 'tasks') {
    root.innerHTML = tasksPage();
  } else {
    root.innerHTML = tasksPage();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  render();
});
