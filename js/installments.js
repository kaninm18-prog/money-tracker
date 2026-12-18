// Money Tracker — Installment plans.
// Loaded as a plain <script> (not a module): functions are global so onclick="..." handlers work.
// (Split out of js/projects.js on 2026-12-18; the code is unchanged.)

// ════════════════════════════════════════════
//  INSTALLMENT PLANS
// ════════════════════════════════════════════
function renderInstallments() {
  var active = installmentPlans.filter(function(p){ return p.status === 'active'; });
  var totalMonthly = active.reduce(function(s,p){ return s + (p.installmentAmount||0); }, 0);

  var summaryEl = document.getElementById('installments-summary');
  if (summaryEl) {
    if (active.length) {
      summaryEl.style.display = 'flex';
      summaryEl.innerHTML =
        '<div><div class="inst-summary-label">Active Plans</div><div class="inst-summary-val">'+active.length+'</div></div>' +
        '<div style="text-align:right"><div class="inst-summary-label">Monthly Commitment</div><div class="inst-summary-val">'+fmtMoney(totalMonthly)+'</div></div>';
    } else {
      summaryEl.style.display = 'none';
    }
  }

  var html = '';
  if (!installmentPlans.length) {
    html = '<div class="empty"><div class="empty-icon">📅</div><p>No installment plans yet.<br>Add a plan to track monthly payments.</p></div>';
  } else {
    var today = todayStr();
    installmentPlans.forEach(function(p) {
      var paid    = p.installmentsPaid || 0;
      var total   = p.installmentCount || 1;
      var pct     = Math.min(100, Math.round(paid / total * 100));
      var remaining = p.remainingAmount || 0;
      var statusCls = p.status || 'active';
      var nextDate  = p.nextInstallmentDate || '';

      // A payment is due (or overdue) if next date exists and is <= today
      var paymentDue = statusCls === 'active' && nextDate && nextDate <= today;
      // Status label for the due-payment row
      var dueLabel = paymentDue
        ? '<span style="color:var(--expense-color);font-weight:600">⚠️ Inst '+(paid+1)+'/'+total+' due '+fmtDate(nextDate)+'</span>'
        : (nextDate ? '<span style="color:var(--income-color)">✅ Up to date · Next: '+fmtDate(nextDate)+'</span>' : '');

      html += '<div class="inst-card '+(statusCls==='cancelled'?'cancelled':statusCls==='completed'?'completed':'')+'">'+
        '<div class="inst-card-header">'+
          '<div><div class="inst-card-desc">'+escQ(p.description||'')+'</div>'+(p.merchant?'<div class="inst-card-merchant">'+escQ(p.merchant)+'</div>':'')+
          '</div>'+
          '<span class="inst-badge '+statusCls+'">'+statusCls+'</span>'+
        '</div>'+
        '<div class="inst-detail-row"><span>Monthly</span><span>'+fmtMoney(p.installmentAmount)+'</span></div>'+
        '<div class="inst-detail-row"><span>Progress</span><span>'+paid+' / '+total+' paid</span></div>'+
        '<div class="inst-detail-row"><span>Remaining</span><span>'+fmtMoney(remaining)+'</span></div>'+
        (p.account?'<div class="inst-detail-row"><span>Account</span><span>'+escQ(p.account)+'</span></div>':'')+
        (dueLabel?'<div class="inst-detail-row" style="margin-top:4px">'+dueLabel+'</div>':'')+
        '<div class="inst-progress"><div class="inst-progress-bar'+(statusCls==='completed'?' done':'')+'" style="width:'+pct+'%"></div></div>'+
        (statusCls==='active'?
          '<div class="inst-actions">'+
            (paymentDue ? '<button class="btn btn-primary" style="font-size:0.82rem;padding:7px 12px" onclick="markInstallmentPaid('+p.rowIndex+')">✓ Mark Inst '+(paid+1)+' Paid</button>' : '')+
            '<button class="acc-edit-btn" onclick="openAddInstallmentPlan('+p.rowIndex+')">✏️ Edit</button>'+
            '<button class="acc-edit-btn" onclick="cancelInstallmentPlan('+p.rowIndex+')">Cancel Plan</button>'+
          '</div>' : '')+
      '</div>';
    });
  }
  var listEl = document.getElementById('installments-list');
  if (listEl) listEl.innerHTML = html;
}

function openAddInstallmentPlan(rowIndex) {
  editingInstallmentRow = rowIndex || null;
  document.getElementById('installment-modal-title').textContent = rowIndex ? 'Edit Installment Plan' : 'Add Installment Plan';
  document.getElementById('save-installment-btn').textContent    = rowIndex ? 'Update Plan' : 'Add Plan';
  document.getElementById('delete-installment-btn').style.display = rowIndex ? 'block' : 'none';
  if (rowIndex) {
    var p = installmentPlans.find(function(x){ return x.rowIndex===rowIndex; });
    if (p) {
      document.getElementById('fin-desc').value          = p.description || '';
      document.getElementById('fin-merchant').value      = p.merchant || '';
      document.getElementById('fin-purchase-date').value = p.purchaseDate || todayStr();
      document.getElementById('fin-total').value         = p.totalAmount || '';
      document.getElementById('fin-months').value        = p.installmentCount || '';
      document.getElementById('fin-first-date').value    = p.firstInstallmentDate || todayStr();
      document.getElementById('fin-preview').style.display = 'block';
      document.getElementById('fin-preview').textContent = fmtMoney(p.installmentAmount) + ' per month for ' + p.installmentCount + ' months';
    }
  } else {
    document.getElementById('fin-desc').value = '';
    document.getElementById('fin-merchant').value = '';
    document.getElementById('fin-purchase-date').value = todayStr();
    document.getElementById('fin-total').value = '';
    document.getElementById('fin-months').value = '';
    document.getElementById('fin-first-date').value = todayStr();
    document.getElementById('fin-preview').style.display = 'none';
  }

  // Populate account dropdown
  var acctOpts = sortedAccounts().map(function(a){ return '<option value="'+escQ(a.name)+'">'+acctIcon(a.type)+' '+a.name+'</option>'; }).join('');
  document.getElementById('fin-account').innerHTML = acctOpts || '<option value="">No accounts</option>';

  // Populate category dropdown
  var catOpts = expCategories.map(function(c){ return '<option value="'+escQ(c.name)+'">'+catIcon(c.name)+' '+c.name+'</option>'; }).join('');
  document.getElementById('fin-category').innerHTML = catOpts || '<option value="">No categories</option>';

  // Populate project dropdown
  var projOpts = '<option value="">— No project —</option>';
  projects.forEach(function(p){ if (!isDoneProject(p)) projOpts += '<option value="'+escQ(p.name)+'">📁 '+recEsc(p.name)+'</option>'; });
  document.getElementById('fin-project').innerHTML = projOpts;

  openModal('installment-modal');
}

function updateInstallmentPreview() {
  var total = parseFloat(document.getElementById('fin-total').value) || 0;
  var months = parseInt(document.getElementById('fin-months').value) || 0;
  var previewEl = document.getElementById('fin-preview');
  if (total > 0 && months > 0) {
    var monthly = total / months;
    previewEl.textContent = fmtMoney(monthly) + ' per month for ' + months + ' months';
    previewEl.style.display = 'block';
  } else {
    previewEl.style.display = 'none';
  }
}

function saveInstallmentPlan() {
  var desc = document.getElementById('fin-desc').value.trim();
  var total = parseFloat(document.getElementById('fin-total').value);
  var months = parseInt(document.getElementById('fin-months').value);
  var firstDate = document.getElementById('fin-first-date').value;
  var acct = document.getElementById('fin-account').value;
  var cat = document.getElementById('fin-category').value;
  if (!desc) { toast('Enter a description'); return; }
  if (!total || total <= 0) { toast('Enter a valid total amount'); return; }
  if (!months || months < 1) { toast('Enter number of months'); return; }
  if (!firstDate) { toast('Select first installment date'); return; }

  var payload = {
    action: editingInstallmentRow ? 'updateInstallmentPlan' : 'addInstallmentPlan',
    description: desc,
    merchant: document.getElementById('fin-merchant').value.trim(),
    purchaseDate: document.getElementById('fin-purchase-date').value,
    totalAmount: total,
    installmentCount: months,
    installmentAmount: total / months,
    firstInstallmentDate: firstDate,
    account: acct,
    category: cat,
    projectId: document.getElementById('fin-project').value
  };
  if (editingInstallmentRow) {
    payload.rowIndex = editingInstallmentRow;
    var existing = installmentPlans.find(function(x){ return x.rowIndex===editingInstallmentRow; });
    payload.key = existing ? existing.description : '';
    payload.installmentsPaid = existing ? existing.installmentsPaid : 0;
    payload.status = existing ? existing.status : 'active';
  }

  document.getElementById('save-installment-btn').textContent = 'Saving…';
  api(payload).then(function(res){
    if (res.ok) {
      closeModal('installment-modal');
      toast(editingInstallmentRow ? 'Plan updated!' : 'Installment plan added!');
      api({action:'getInstallmentPlans'}).then(function(r){ if(r.ok){ installmentPlans=r.installmentPlans||[]; renderInstallments(); } });
    } else { toast('Error: '+(res.error||'?')); }
    document.getElementById('save-installment-btn').textContent = editingInstallmentRow ? 'Update Plan' : 'Add Plan';
  }).catch(function(){ toast('Connection error'); document.getElementById('save-installment-btn').textContent = 'Add Plan'; });
}

function cancelInstallmentPlan(rowIndex) {
  if (!confirm('Cancel this installment plan? History will be kept.')) return;
  var existing = installmentPlans.find(function(x){ return x.rowIndex===rowIndex; });
  if (!existing) return;
  api({action:'updateInstallmentPlan', rowIndex:rowIndex, key:existing.description, status:'cancelled', merchant:existing.merchant, purchaseDate:existing.purchaseDate, projectId:existing.projectId,
       description:existing.description, totalAmount:existing.totalAmount,
       installmentCount:existing.installmentCount, firstInstallmentDate:existing.firstInstallmentDate,
       account:existing.account, category:existing.category, installmentsPaid:existing.installmentsPaid
  }).then(function(res){
    if (res.ok) { toast('Plan cancelled'); api({action:'getInstallmentPlans'}).then(function(r){ if(r.ok){ installmentPlans=r.installmentPlans||[]; renderInstallments(); } }); }
    else { toast('Error: '+res.error); }
  });
}

function deleteCurrentInstallment() {
  if (!editingInstallmentRow || !confirm('Permanently delete this installment plan? This cannot be undone.')) return;
  var ex0 = installmentPlans.find(function(x){ return x.rowIndex===editingInstallmentRow; });
  api({action:'deleteInstallmentPlan', rowIndex:editingInstallmentRow, key: ex0 ? ex0.description : ''}).then(function(res){
    if (res.ok) { closeModal('installment-modal'); toast('Plan deleted'); api({action:'getInstallmentPlans'}).then(function(r){ if(r.ok){ installmentPlans=r.installmentPlans||[]; renderInstallments(); } }); }
    else { toast('Error: '+res.error); }
  });
}

function markInstallmentPaid(rowIndex) {
  if (!confirm('Record this month\'s installment payment as an expense now?')) return;
  var ip = installmentPlans.find(function(x){ return x.rowIndex===rowIndex; });
  api({action:'markInstallmentPaid', rowIndex:rowIndex, key: ip ? ip.description : ''}).then(function(res){
    if (res.ok) {
      toast('Installment ' + res.instNum + ' marked paid ✓');
      // Refresh installment list and accounts (balance changes)
      Promise.all([
        api({action:'getInstallmentPlans'}),
        api({action:'getAccounts'})
      ]).then(function(results){
        if (results[0].ok) { installmentPlans = results[0].installmentPlans||[]; renderInstallments(); }
        if (results[1].ok) { accounts = results[1].accounts; totalBalance = results[1].totalBalance; renderDashboard(); renderAccountCards(); renderAccountsPage(); }
      });
    } else { toast('Error: '+(res.error||'?')); }
  }).catch(function(){ toast('Connection error'); });
}
