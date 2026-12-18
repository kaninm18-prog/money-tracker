// Money Tracker — Budget planner.
// Loaded as a plain <script> (not a module): functions are global so onclick="..." handlers work.
// (Split out of js/projects.js on 2026-12-18; the code is unchanged.)

// ════════════════════════════════════════════
//  BUDGET PLANNER
// ════════════════════════════════════════════
function renderBudgetPlanner() {
  var totalLimit = budgets.reduce(function(s,b){ return s+(b.monthlyLimit||0); }, 0);
  var totalSpent = budgets.reduce(function(s,b){ return s+(b.spent||0); }, 0);
  var overviewEl = document.getElementById('budget-overview-card');
  if (overviewEl) {
    if (budgets.length) {
      var ovPct = totalLimit > 0 ? Math.round(totalSpent/totalLimit*100) : 0;
      overviewEl.innerHTML = '<div class="budget-overview">' +
        '<div class="budget-overview-title">Total Budget Overview</div>' +
        '<div class="budget-overview-row">' +
          '<div><div class="budget-overview-spent">'+fmtMoney(totalSpent)+'</div><div class="budget-overview-limit">of '+fmtMoney(totalLimit)+' limit</div></div>' +
          '<div class="budget-overview-pct">'+ovPct+'%</div>' +
        '</div>' +
      '</div>';
    } else {
      overviewEl.innerHTML = '';
    }
  }

  var html = '';
  if (!budgets.length) {
    html = '<div class="empty"><div class="empty-icon">📊</div><p>No budgets set yet.<br>Set a monthly limit for each category.</p></div>';
  } else {
    budgets.forEach(function(b) {
      var pct = b.monthlyLimit > 0 ? Math.min(100, Math.round((b.spent||0)/b.monthlyLimit*100)) : 0;
      var alertPct = Math.round((b.alertThreshold||0.8)*100);
      var barCls = pct >= 90 ? 'red' : pct >= alertPct ? 'amber' : '';
      html += '<div class="budget-item">' +
        '<div class="budget-item-header">' +
          '<div class="budget-item-icon">'+catIcon(b.category)+'</div>' +
          '<div class="budget-item-name">'+escQ(b.category)+'</div>' +
          '<div class="budget-item-pct" style="color:'+(pct>=90?'var(--expense-color)':pct>=alertPct?'var(--transfer-color)':'var(--income-color)')+'">'+pct+'%</div>' +
        '</div>' +
        '<div class="budget-bar-wrap"><div class="budget-bar '+barCls+'" style="width:'+pct+'%"></div></div>' +
        '<div class="budget-item-footer"><span>'+fmtMoney(b.spent||0)+' spent</span><span>Limit: '+fmtMoney(b.monthlyLimit)+'</span></div>' +
        '<div class="budget-item-actions">' +
          '<button class="acc-edit-btn" onclick="openSetBudget(\''+escQ(b.category)+'\','+b.monthlyLimit+','+alertPct+','+(b.appliesToProjects?1:0)+','+b.rowIndex+')">✏️ Edit</button>' +
          '<button class="acc-del-btn" onclick="deleteBudget('+b.rowIndex+',\''+escQ(b.category)+'\')">🗑️ Delete</button>' +
        '</div>' +
      '</div>';
    });
  }
  var listEl = document.getElementById('budget-list');
  if (listEl) listEl.innerHTML = html;
}

function openSetBudget(category, limit, threshold, includeProjects, rowIndex) {
  document.getElementById('budget-modal').dataset.rowIndex = rowIndex || '';
  document.getElementById('budget-modal').dataset.key = rowIndex ? (category || '') : '';

  // Populate category dropdown
  var catOpts = expCategories.map(function(c){ return '<option value="'+escQ(c.name)+'">'+catIcon(c.name)+' '+c.name+'</option>'; }).join('');
  document.getElementById('fb-category').innerHTML = catOpts || '<option value="">No categories</option>';
  if (category) {
    document.getElementById('fb-category').value = category;
    document.getElementById('budget-modal-title').textContent = 'Edit Budget';
  } else {
    document.getElementById('budget-modal-title').textContent = 'Set Budget';
  }
  document.getElementById('fb-limit').value = limit || '';
  document.getElementById('fb-threshold').value = threshold || 80;
  document.getElementById('fb-include-projects').checked = !!includeProjects;
  openModal('budget-modal');
}

function saveBudget() {
  var category = document.getElementById('fb-category').value;
  var limit = parseFloat(document.getElementById('fb-limit').value);
  if (!category) { toast('Select a category'); return; }
  if (!limit || limit <= 0) { toast('Enter a valid limit'); return; }
  var rowIndex = document.getElementById('budget-modal').dataset.rowIndex;
  var payload = {
    action: rowIndex ? 'setBudget' : 'setBudget',
    category: category,
    monthlyLimit: limit,
    alertThreshold: (parseFloat(document.getElementById('fb-threshold').value) || 80) / 100,
    appliesToProjects: document.getElementById('fb-include-projects').checked
  };
  if (rowIndex) { payload.rowIndex = parseInt(rowIndex); payload.key = document.getElementById('budget-modal').dataset.key || ''; }
  document.getElementById('save-budget-btn').textContent = 'Saving…';
  api(payload).then(function(res){
    if (res.ok) {
      closeModal('budget-modal');
      toast('Budget saved!');
      api({action:'getBudgets', month:viewMonth, year:viewYear}).then(function(r){ if(r.ok){ budgets=r.budgets||[]; renderBudgetPlanner(); } });
    } else { toast('Error: '+(res.error||'?')); }
    document.getElementById('save-budget-btn').textContent = 'Save Budget';
  }).catch(function(){ toast('Connection error'); document.getElementById('save-budget-btn').textContent = 'Save Budget'; });
}

function deleteBudget(rowIndex, category) {
  if (!confirm('Remove budget for "'+category+'"?')) return;
  api({action:'deleteBudget', rowIndex:rowIndex, key:category}).then(function(res){
    if (res.ok) { toast('Budget removed'); api({action:'getBudgets', month:viewMonth, year:viewYear}).then(function(r){ if(r.ok){ budgets=r.budgets||[]; renderBudgetPlanner(); } }); }
    else { toast('Error: '+res.error); }
  });
}
