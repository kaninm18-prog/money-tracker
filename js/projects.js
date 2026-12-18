// Money Tracker — Projects page and project detail.
// Loaded as a plain <script> (not a module): functions are global so onclick="..." handlers work.
// (Split out of js/projects.js on 2026-12-18; the code is unchanged.)

// ════════════════════════════════════════════
//  PROJECTS PAGE
// ════════════════════════════════════════════
function setProjectsTab(tab) {
  activeProjectsTab = tab;
  ['projects','receivables','installments','budget'].forEach(function(t){
    document.getElementById('proj-tab-'+t).classList.toggle('active', t===tab);
    document.getElementById('proj-panel-'+t).style.display = t===tab ? 'block' : 'none';
  });
}

// Completed projects are hidden from the list (and the pickers) until "Show completed" is tapped. Display only.
var showCompletedProjects = false;
function isDoneProject(p) { return p && p.status === 'completed'; }
function projectCardHtml(p) {
  var done = isDoneProject(p);
  var pct = p.budget > 0 ? Math.min(100, Math.round(p.spent/p.budget*100)) : 0;
  var over = p.budget > 0 && p.spent > p.budget;
  var dateRange = (p.startDate ? fmtDate(p.startDate) : '') + (p.endDate ? ' – '+fmtDate(p.endDate) : '');
  if (done) dateRange = '<span class="project-done">✓ Completed' + (p.completedDate ? ' ' + fmtDateY(p.completedDate) : '') + '</span>' + (dateRange ? ' · ' + dateRange : '');
  return '<div class="project-card' + (done ? ' completed' : '') + '">' +
    '<div class="project-card-header" style="cursor:pointer" onclick="openProjectDetail(\''+escQ(p.name)+'\')">' +
      '<div><div class="project-card-name">' + (done ? '✓ ' : '📁 ') + recEsc(p.name) + '</div><div class="project-card-dates">'+dateRange+'</div></div>' +
      '<div class="project-card-amount"><div class="project-card-spent">'+fmtMoney(p.spent)+'</div>' +
        (p.budget ? '<div class="project-card-budget">of '+fmtMoney(p.budget)+'</div>' : '') +
      '</div>' +
    '</div>' +
    (p.budget ? '<div class="project-progress-wrap"><div class="project-progress-bar'+(over?' over':'')+'" style="width:'+pct+'%"></div></div>' : '') +
    '<div class="project-actions">' +
      '<button class="acc-edit-btn" onclick="openEditProject('+p.rowIndex+')">✏️ Edit</button>' +
      '<button class="acc-del-btn" onclick="deleteProject('+p.rowIndex+',\''+escQ(p.name)+'\')">🗑️ Delete</button>' +
    '</div>' +
  '</div>';
}
function renderProjectsPage() {
  var html = '';
  var active = projects.filter(function(p){ return !isDoneProject(p); }), done = projects.filter(isDoneProject);
  if (!projects.length) {
    html = '<div class="empty"><div class="empty-icon">📁</div><p>No projects yet.<br>Use projects to track trip or event costs separately from monthly expenses.</p></div>';
  } else {
    if (!active.length) html += '<div class="empty"><div class="empty-icon">✓</div><p>All projects are completed.</p></div>';
    active.forEach(function(p){ html += projectCardHtml(p); });
    if (done.length) {
      html += '<button class="btn btn-ghost btn-sm projects-done-toggle" onclick="toggleCompletedProjects()">' +
        (showCompletedProjects ? 'Hide completed' : '✓ Show completed (' + done.length + ')') + '</button>';
      if (showCompletedProjects) {
        // most recently completed first
        done.slice().sort(function(x, y){ return String(y.completedDate || '').localeCompare(String(x.completedDate || '')); })
          .forEach(function(p){ html += projectCardHtml(p); });
      }
    }
  }
  document.getElementById('projects-list').innerHTML = html;
}
function toggleCompletedProjects() { showCompletedProjects = !showCompletedProjects; renderProjectsPage(); }
function reloadProjects() {
  return api({action:'getProjects'}).then(function(r){ if (r.ok) { projects = r.projects; renderProjectsPage(); populateProjectDropdown(); } });
}
// Complete / Reopen, from the project's detail view
function setProjectStatusFromDetail(status) {
  var p = projectDetail && projectDetail.project;
  if (!p) return;
  var btn = document.getElementById('pd-status-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  api({ action: 'setProjectStatus', key: p.name, rowIndex: p.rowIndex, status: status }).then(function(res) {
    if (!res.ok) {
      if (btn) btn.disabled = false;
      renderProjectActions();
      toast(/Unknown action/.test(res.error || '') ? 'Redeploy Apps Script to complete projects' : 'Error: ' + (res.error || '?'));
      return;
    }
    closeModal('project-detail-modal');
    toast(status === 'completed' ? 'Completed — hidden from the list (Show completed brings it back)' : 'Project reopened', 3500);
    reloadProjects();
  }).catch(function(){ if (btn) btn.disabled = false; renderProjectActions(); toast('Needs a connection'); });
}
function renderProjectActions() {
  var el = document.getElementById('pd-actions'), p = projectDetail && projectDetail.project;
  if (!el) return;
  el.innerHTML = !p ? '' : isDoneProject(p)
    ? '<div class="balance-mode-desc" style="margin-bottom:8px">✓ Completed' + (p.completedDate ? ' on ' + fmtDateY(p.completedDate) : '') + '. Hidden from the projects list and from the project picker.</div>' +
      '<button class="btn btn-ghost" id="pd-status-btn" onclick="setProjectStatusFromDetail(\'active\')">↩ Reopen project</button>'
    : '<button class="btn btn-ghost" id="pd-status-btn" onclick="setProjectStatusFromDetail(\'completed\')">✓ Mark as completed</button>' +
      '<div class="balance-mode-desc" style="margin-top:6px">Hides it from the list and the project picker. Its spending stays in every report.</div>';
}

// ── Project detail: every expense of one project across all months, with breakdowns ──
var projectDetail = null;        // last getProjectDetail answer (cleared on lock, like the other data)
function openProjectDetail(name) {
  projectDetail = null;
  document.getElementById('pd-title').textContent = '📁 ' + name;
  document.getElementById('pd-body').innerHTML = '<div class="loading-wrap"><div class="spinner"></div></div>';
  document.getElementById('pd-actions').innerHTML = '';
  openModal('project-detail-modal');
  api({ action: 'getProjectDetail', name: name }).then(function(res) {
    if (!res || !res.ok) {
      document.getElementById('pd-body').innerHTML = '';
      toast(res && /Unknown action/.test(res.error || '') ? 'Redeploy Apps Script to see project details' : 'Error: ' + ((res && res.error) || '?'));
      return;
    }
    projectDetail = res;
    renderProjectDetail();
  }).catch(function() { document.getElementById('pd-body').innerHTML = ''; toast('Project details need a connection'); });
}
function renderProjectDetail() {
  var d = projectDetail, el = document.getElementById('pd-body');
  if (!d || !el) return;
  renderProjectActions();
  var p = d.project, pct = p.budget > 0 ? Math.round(p.spent / p.budget * 100) : 0, over = p.budget > 0 && p.spent > p.budget;
  var dates = (p.startDate ? fmtDateY(p.startDate) : '') + (p.endDate ? ' – ' + fmtDateY(p.endDate) : '');
  var html = '<div class="project-card" style="box-shadow:none;padding:0 0 6px">' +
    '<div class="project-card-header"><div><div class="project-card-dates">' + (dates || 'No dates') + ' · ' + p.count + ' expense' + (p.count === 1 ? '' : 's') + '</div></div>' +
    '<div class="project-card-amount"><div class="project-card-spent">' + fmtMoney(p.spent) + '</div>' +
    (p.budget ? '<div class="project-card-budget">of ' + fmtMoney(p.budget) + ' · ' + (over ? fmtMoney(p.spent - p.budget) + ' over' : fmtMoney(p.budget - p.spent) + ' left') + '</div>' : '') + '</div></div>' +
    (p.budget ? '<div class="project-progress-wrap"><div class="project-progress-bar' + (over ? ' over' : '') + '" style="width:' + Math.min(100, pct) + '%"></div></div>' : '') + '</div>';
  if (!d.expenses.length) { el.innerHTML = html + '<div class="empty"><div class="empty-icon">📁</div><p>No expenses in this project yet.<br>Pick the project when you add an expense.</p></div>'; return; }
  // by category: share of the project's spending
  html += '<div class="card-title" style="margin-top:10px">By category</div>';
  d.categories.forEach(function(c) {
    var share = p.spent > 0 ? Math.round(c.amount / p.spent * 100) : 0;
    html += '<div class="pd-row"><span>' + catIcon(c.category) + ' ' + recEsc(c.category) + '</span><span><b>' + fmtMoney(c.amount) + '</b> · ' + share + '%</span></div>' +
      '<div class="project-progress-wrap" style="margin:2px 0 8px"><div class="project-progress-bar" style="width:' + share + '%;background:' + catColor(c.category, d.categories.map(function(x){ return { name: x.category }; })) + '"></div></div>';
  });
  if (d.months.length > 1) {
    html += '<div class="card-title" style="margin-top:10px">By month</div>';
    d.months.forEach(function(m) {
      var parts = m.month.split('-');
      html += '<div class="pd-row"><span>' + MONTH_NAMES[parseInt(parts[1], 10) - 1] + ' ' + parts[0] + '</span><span><b>' + fmtMoney(m.amount) + '</b></span></div>';
    });
  }
  // expenses, newest first, grouped by month; tapping one opens it for editing
  html += '<div class="card-title" style="margin-top:14px">Expenses</div>';
  var cur = '';
  d.expenses.forEach(function(t) {
    var ym = t.date.substring(0, 7);
    if (ym !== cur) {
      cur = ym;
      var tot = d.months.filter(function(m){ return m.month === ym; })[0];
      html += '<div class="txn-date-header"><span>' + MONTH_NAMES[parseInt(ym.substring(5, 7), 10) - 1] + ' ' + ym.substring(0, 4) + '</span><span>' + fmtMoney(tot ? tot.amount : 0) + '</span></div>';
    }
    html += txnHtml(t).replace('onclick="openEditExpense(', 'onclick="closeModal(\'project-detail-modal\');openEditExpense(')
      .replace('<span class="project-badge">📁 ' + t.projectId + '</span>', '<span class="project-badge">' + fmtDate(t.date) + '</span>');
  });
  el.innerHTML = html;
}

function openAddProject() {
  editingProjectRow = null;
  document.getElementById('project-modal-title').textContent = 'New Project';
  document.getElementById('save-project-btn').textContent = 'Create Project';
  document.getElementById('fp-name').value  = '';
  document.getElementById('fp-budget').value = '';
  document.getElementById('fp-start').value = todayStr();
  document.getElementById('fp-end').value   = '';
  openModal('project-modal');
}

function openEditProject(rowIndex) {
  var p = projects.find(function(x){ return x.rowIndex===rowIndex; });
  if (!p) return;
  editingProjectRow = rowIndex;
  editingProjectKey = p.name;
  document.getElementById('project-modal-title').textContent = 'Edit Project';
  document.getElementById('save-project-btn').textContent = 'Save Changes';
  document.getElementById('fp-name').value   = p.name;
  document.getElementById('fp-budget').value = p.budget || '';
  document.getElementById('fp-start').value  = p.startDate || '';
  document.getElementById('fp-end').value    = p.endDate || '';
  openModal('project-modal');
}

function saveProject() {
  var name = document.getElementById('fp-name').value.trim();
  if (!name) { toast('Enter a project name'); return; }
  var payload = {
    name: name,
    budget:    parseFloat(document.getElementById('fp-budget').value) || 0,
    startDate: document.getElementById('fp-start').value,
    endDate:   document.getElementById('fp-end').value
  };
  if (editingProjectRow) { payload.action='updateProject'; payload.rowIndex=editingProjectRow; payload.key=editingProjectKey; }
  else { payload.action='addProject'; }
  document.getElementById('save-project-btn').textContent = 'Saving…';
  api(payload).then(function(res) {
    if (res.ok) {
      closeModal('project-modal');
      toast(editingProjectRow ? 'Project updated!' : 'Project created!');
      reloadProjects();
    } else { toast('Error: '+res.error); }
    document.getElementById('save-project-btn').textContent = editingProjectRow ? 'Save Changes' : 'Create Project';
  });
}

function deleteProject(rowIndex, name) {
  if (!confirm('Delete project "'+name+'"?\nExpenses logged to this project will remain but lose their project tag.')) return;
  api({action:'deleteProject', rowIndex:rowIndex, key:name}).then(function(res){
    if (res.ok) { toast('Deleted'); reloadProjects(); }
    else { toast('Error: '+res.error); }
  });
}

// The pickers list active projects only. An expense already in a completed project keeps it when edited:
// setProjectPicker adds that one project back as an option, so saving never drops its project.
function populateProjectDropdown() {
  var opts = '<option value="">— No project (regular expense) —</option>';
  projects.forEach(function(p){ if (!isDoneProject(p)) opts += '<option value="'+escQ(p.name)+'">📁 '+recEsc(p.name)+'</option>'; });
  var sel = document.getElementById('fe-project');
  if (sel) sel.innerHTML = opts;
}
function setProjectPicker(id, name) {
  populateProjectDropdown();
  var sel = document.getElementById(id);
  if (!sel) return;
  var p = name ? projects.find(function(x){ return x.name === name; }) : null;
  if (isDoneProject(p)) {
    var o = document.createElement('option');
    o.value = name; o.textContent = '✓ ' + name + ' (completed)';
    sel.appendChild(o);
  }
  sel.value = name || '';
}
