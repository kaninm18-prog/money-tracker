// Money Tracker — Salary: set up once (Settings → Salary), then on each pay day the dashboard shows a card with the
// gross pay and the deductions (tax, social security, provident fund, your own) to check and change; Add creates the
// Income row and one deduction row each (backend addSalary, src/26_salary.gs). Deductions are not spending: they have
// their own transaction type ('deduction') and their own form here.
// Loaded as a plain <script> (not a module): functions are global so onclick="..." handlers work.

var salaryPlans = [];          // getSalary: each salary with its pay days still waiting (cleared on lock)
var salaryDrafts = {};         // what was typed on a card but not added yet, by salary name + pay day (cleared on lock)
var editingSalary = null;      // the salary open in the setup form
var editingDeductionRow = null;
var DEDUCTION_TYPES = ['Tax', 'Social Security', 'Provident fund', 'Other deduction'];
var DEDUCTION_ICONS = { 'Tax': '🏛️', 'Social Security': '🛡️', 'Provident fund': '🏢', 'Other deduction': '➖' };
// More income than the gross pay: paid with it, or paid by the company for you (taxed as income but never reaches your
// account, e.g. housing loan interest: added as income and taken off again). Same names in src/26_salary.gs.
var EXTRA_INCOME = 'Extra income', PAID_BENEFIT = 'Company-paid benefit';
DEDUCTION_ICONS[EXTRA_INCOME] = '➕'; DEDUCTION_ICONS[PAID_BENEFIT] = '🎁';
function salSign(type) { return type === EXTRA_INCOME ? '+฿' : type === PAID_BENEFIT ? '±฿' : '−฿'; }
function salNoAmount(v) { return v === '' || v === null || v === undefined; }
// A box's number, or '' while it is empty (an amount still to fill in, not zero)
function salVal(v) { return String(v).trim() === '' ? '' : salNum(v); }
function salLinesNet(lines) {
  return lines.reduce(function(t, l) {
    var a = salNum(l.amount);
    return l.type === PAID_BENEFIT ? t : l.type === EXTRA_INCOME ? t + a : t - a;
  }, 0);
}
function dedIcon(type) { return DEDUCTION_ICONS[type] || '➖'; }
function salNum(v) { var n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n * 100) / 100; }
function salById(ri) { return salaryPlans.filter(function(s){ return s.rowIndex === ri; })[0] || null; }
function salTypeOptions(sel, withIncome) {
  return (withIncome ? [EXTRA_INCOME, PAID_BENEFIT] : []).concat(DEDUCTION_TYPES)
    .map(function(t){ return '<option value="' + t + '"' + (t === sel ? ' selected' : '') + '>' + t + '</option>'; }).join('');
}

// ════════════════════════════════════════════
//  DASHBOARD CARD — one block per salary with a pay day waiting
// ════════════════════════════════════════════
function salDraftKey(s) { return s.name + '|' + s.pending[0]; }
function salDraft(s) {
  var k = salDraftKey(s);
  if (!salaryDrafts[k]) salaryDrafts[k] = { gross: s.gross,
    lines: (s.deductions || []).map(function(l){ return { name: l.name, type: l.type, amount: l.ask ? '' : l.amount, ask: !!l.ask }; }), extra: [], remember: false };
  return salaryDrafts[k];
}
function salNet(d) {
  return Math.round((d.gross + salLinesNet(d.lines.concat(d.extra))) * 100) / 100;
}
// Under the net: what is still to fill in, or what to do with it
function salNetHint(d) {
  var n = d.lines.filter(function(l){ return salNoAmount(l.amount); }).length;
  return n ? 'Fill in ' + (n === 1 ? 'the empty amount' : 'the ' + n + ' empty amounts') + ' first (0 if none).' : 'Check it against what arrived in your account.';
}
function renderSalaryCard() {
  var card = document.getElementById('salary-card');
  if (!card) return;
  var due = salaryPlans.filter(function(s){ return s.pending && s.pending.length; });
  card.style.display = due.length ? '' : 'none';
  document.getElementById('salary-list').innerHTML = due.map(salaryCardHtml).join('');
}
function salaryCardHtml(s) {
  var d = salDraft(s), ri = s.rowIndex, date = s.pending[0], more = s.pending.length - 1;
  var amt = function(id, v, sign) {
    return '<div class="amount-wrap sal-amt"><span class="amount-prefix">' + (sign || '฿') + '</span>' +
      '<input type="number" class="form-control" id="' + id + '" step="0.01" inputmode="decimal" placeholder="Amount" value="' + (v || v === 0 ? v : '') + '" oninput="salInput(' + ri + ')"></div>';
  };
  var html = '<div class="sal-block" id="sal-' + ri + '">' +
    '<div class="ask-head"><div class="ask-name">' + recEsc(s.name) + '</div>' +
    '<div class="ask-sub">Pay day ' + fmtDateY(date) + ' · ' + recEsc(s.account) +
    (more ? ' · ' + more + ' more ' + (more === 1 ? 'month' : 'months') + ' waiting' : '') + '</div></div>' +
    '<div class="sal-line sal-gross"><span class="sal-lbl">💼 Gross salary</span>' + amt('sal-g-' + ri, d.gross) + '</div>';
  d.lines.forEach(function(l, i) {
    html += '<div class="sal-line"><span class="sal-lbl">' + dedIcon(l.type) + ' ' + recEsc(l.name || l.type) +
      (l.name || l.type === PAID_BENEFIT ? '<span class="sal-type">' + (l.type === PAID_BENEFIT ? 'Counted as income, not paid to you' : recEsc(l.type)) + '</span>' : '') +
      '</span>' + amt('sal-d-' + ri + '-' + i, l.amount, salSign(l.type)) + '</div>';
  });
  d.extra.forEach(function(x, j) {
    html += '<div class="sal-line sal-extra">' +
      '<input type="text" class="form-control sal-xname" id="sal-xn-' + ri + '-' + j + '" placeholder="e.g. Overtime" value="' + escAttr(x.name) + '" oninput="salInput(' + ri + ')">' +
      '<select class="form-control sal-xkind" id="sal-xk-' + ri + '-' + j + '" onchange="salInput(' + ri + ')">' + salTypeOptions(x.type, true) + '</select>' +
      amt('sal-xa-' + ri + '-' + j, x.amount, salSign(x.type)) +
      '<button class="sal-x" title="Remove" onclick="salRemoveLine(' + ri + ',' + j + ')">✕</button></div>';
  });
  var net = salNet(d);
  html += '<button class="nudge-btn ghost sal-addline" onclick="salAddLine(' + ri + ')">+ Add a line (bonus, overtime, another deduction)</button>' +
    '<div class="sal-net"><span>Net to your bank</span><b id="sal-net-' + ri + '" class="' + (net < 0 ? 'neg' : '') + '">' + fmtMoney(net) + '</b></div>' +
    '<div class="balance-mode-desc" id="sal-hint-' + ri + '">' + salNetHint(d) + '</div>' +
    '<label class="sal-remember"><input type="checkbox" id="sal-rem-' + ri + '"' + (d.remember ? ' checked' : '') + ' onchange="salInput(' + ri + ')"> Use these amounts from now on</label>' +
    '<div class="sal-actions"><button class="btn btn-primary btn-sm sal-add" onclick="addSalaryNow(' + ri + ')">Add</button>' +
    '<button class="nudge-btn ghost sal-skip" onclick="skipSalaryNow(' + ri + ')">No salary this month</button></div></div>';
  return html;
}
// Copy what is typed into the draft and update the net (no redraw, so the box being typed in keeps its focus)
function salRead(ri) {
  var s = salById(ri); if (!s || !s.pending || !s.pending.length) return null;
  var d = salDraft(s), v = function(id){ var el = document.getElementById(id); return el ? el.value : ''; };
  if (!document.getElementById('sal-g-' + ri)) return d;
  d.gross = salNum(v('sal-g-' + ri));
  d.lines.forEach(function(l, i){ l.amount = salVal(v('sal-d-' + ri + '-' + i)); });
  d.extra.forEach(function(x, j){ x.name = v('sal-xn-' + ri + '-' + j).trim(); x.type = v('sal-xk-' + ri + '-' + j) || EXTRA_INCOME; x.amount = salVal(v('sal-xa-' + ri + '-' + j)); });
  var rem = document.getElementById('sal-rem-' + ri); d.remember = !!(rem && rem.checked);
  return d;
}
function salInput(ri) {
  var d = salRead(ri); if (!d) return;
  var el = document.getElementById('sal-net-' + ri), net = salNet(d);
  if (el) { el.textContent = fmtMoney(net); el.className = net < 0 ? 'neg' : ''; }
  var hint = document.getElementById('sal-hint-' + ri); if (hint) hint.textContent = salNetHint(d);
  d.extra.forEach(function(x, j) {                  // the sign in front of an extra line follows its kind
    var box = document.getElementById('sal-xa-' + ri + '-' + j);
    if (box) box.previousSibling.textContent = salSign(x.type);
  });
}
function salAddLine(ri) {
  var d = salRead(ri); if (!d) return;
  d.extra.push({ name: '', type: EXTRA_INCOME, amount: '' });
  renderSalaryCard();
  var el = document.getElementById('sal-xn-' + ri + '-' + (d.extra.length - 1)); if (el) el.focus();
}
function salRemoveLine(ri, j) {
  var d = salRead(ri); if (!d) return;
  d.extra.splice(j, 1);
  renderSalaryCard();
}
function salResult(res, okMsg) {
  if (res && res.ok) { toast(okMsg); loadAll(); return true; }
  if (res && /Unknown action/.test(res.error || '')) { toast('Update the backend first: it deploys from main automatically'); return false; }
  if (res && res.stale) { toast('That salary was changed on another device'); loadAll(); return false; }
  toast('Error: ' + ((res && res.error) || '?'), 5000);
  return false;
}
function addSalaryNow(ri) {
  var s = salById(ri), d = salRead(ri); if (!s || !d) return;
  if (!(d.gross > 0)) { toast('Enter the gross salary'); document.getElementById('sal-g-' + ri).focus(); return; }
  var i = d.lines.findIndex(function(l){ return salNoAmount(l.amount); });
  if (i >= 0) { toast('Enter the amount for ' + (d.lines[i].name || d.lines[i].type) + ' (0 if none)'); document.getElementById('sal-d-' + ri + '-' + i).focus(); return; }
  var net = salNet(d);
  if (net < 0) { toast('The deductions are more than the pay'); return; }
  var deductions = d.lines.map(function(l){ return { name: l.name, type: l.type, amount: l.amount, ask: l.ask }; });
  var extras = [];
  d.extra.forEach(function(x) {
    if (!(x.amount > 0)) return;
    var line = { name: x.name, type: x.type, amount: x.amount };
    if (x.type === EXTRA_INCOME || x.type === PAID_BENEFIT) extras.push(line); else deductions.push(line);
  });
  var key = salDraftKey(s), btn = document.querySelector('#sal-' + ri + ' .sal-add');
  btn.disabled = true; btn.textContent = 'Adding…';
  api({ action: 'addSalary', key: s.name, rowIndex: s.rowIndex, dueDate: s.pending[0], gross: d.gross, deductions: deductions,
        extras: extras, remember: d.remember, id: newClientId('I') })
    .then(function(res) {
      btn.disabled = false; btn.textContent = 'Add';
      if (salResult(res, 'Salary added · ' + fmtMoney(net) + ' to ' + s.account)) delete salaryDrafts[key];
    })
    .catch(function() { btn.disabled = false; btn.textContent = 'Add'; toast('Adding a salary needs a connection'); });
}
function skipSalaryNow(ri) {
  var s = salById(ri); if (!s || !s.pending || !s.pending.length) return;
  if (!confirm('No ' + s.name + ' for ' + fmtDateY(s.pending[0]) + '?\n\nNothing is added for this pay day.')) return;
  var key = salDraftKey(s);
  api({ action: 'skipSalary', key: s.name, rowIndex: s.rowIndex, dueDate: s.pending[0] })
    .then(function(res) { if (salResult(res, 'Skipped ' + s.name + ' for ' + fmtDateY(s.pending[0]))) delete salaryDrafts[key]; })
    .catch(function() { toast('Needs a connection'); });
}

// ════════════════════════════════════════════
//  SETTINGS — set up a salary
// ════════════════════════════════════════════
function renderSalarySettings() {
  var el = document.getElementById('settings-salary');
  if (!el) return;
  var btn = document.getElementById('sal-new-btn');
  if (btn) btn.textContent = salaryPlans.length ? '+ Add another salary' : '+ Set up salary';
  if (!salaryPlans.length) { el.innerHTML = '<div class="balance-mode-desc">Not set up yet.</div>'; return; }
  el.innerHTML = salaryPlans.map(function(s) {
    var lines = s.deductions || [], ask = lines.filter(function(l){ return l.ask; }).length;
    var sub = 'Day ' + s.dayOfMonth + ' · ' + recEsc(s.account) + ' · ' + lines.length + (lines.length === 1 ? ' line' : ' lines') + (ask ? ', ' + ask + ' to fill in on pay day' : '') + (s.status !== 'active' ? ' · Paused' : '');
    return '<div class="rec-row' + (s.status !== 'active' ? ' rec-paused' : '') + '" onclick="openSalarySetup(' + s.rowIndex + ')">' +
      '<div class="rec-main"><div class="rec-name">💼 ' + recEsc(s.name) + '</div><div class="rec-sub">' + sub + '</div></div>' +
      '<div class="rec-amt sal-gross-amt">' + fmtMoney(s.gross) + '<div class="rec-sub">net ' + (ask ? '~' : '') + fmtMoney(s.gross + salLinesNet(lines)) + '</div></div></div>';
  }).join('');
}
// A deduction or a company-paid benefit can name a loan in the Wealth Planner (the housing loan paid through payroll):
// its rows are then sent to the Wealth Planner, where they pre-fill that loan's monthly card. The money here is unchanged.
var SAL_LOAN_TYPES = ['Other deduction', PAID_BENEFIT];
function salLoanVis(sel) {
  var box = sel.parentNode.querySelector('.sal-xloan');
  if (box) box.style.display = SAL_LOAN_TYPES.indexOf(sel.value) >= 0 ? '' : 'none';
}
function salLineHtml(l) {
  var loanable = SAL_LOAN_TYPES.indexOf(l.type) >= 0;
  return '<div class="sal-line sal-extra sal-setline">' +
    '<input type="text" class="form-control sal-xname" placeholder="Name (optional)" value="' + escAttr(l.name || '') + '">' +
    '<select class="form-control sal-xkind" onchange="salSetupNet();salLoanVis(this)">' + salTypeOptions(l.type, true) + '</select>' +
    '<div class="amount-wrap sal-amt"><span class="amount-prefix">฿</span><input type="number" class="form-control" step="0.01" inputmode="decimal" placeholder="Ask me" value="' + (l.ask || salNoAmount(l.amount) ? '' : l.amount) + '" oninput="salSetupNet()"></div>' +
    '<button class="sal-x" title="Remove" onclick="this.parentNode.remove();salSetupNet()">✕</button>' +
    '<input type="text" class="form-control sal-xloan" placeholder="Pays a loan? Its name in Wealth Planner (optional)" value="' + escAttr(l.loan || '') + '"' + (loanable ? '' : ' style="display:none"') + '></div>';
}
function salSetupLines() {
  var out = [];
  document.querySelectorAll('#sal-set-lines .sal-setline').forEach(function(row) {
    var amt = salVal(row.querySelector('input[type=number]').value);
    var l = { name: row.querySelector('.sal-xname').value.trim(), type: row.querySelector('.sal-xkind').value, amount: amt };
    if (salNoAmount(amt)) l.ask = true;               // left blank: typed in on the card each pay day
    var loan = row.querySelector('.sal-xloan');
    if (loan && SAL_LOAN_TYPES.indexOf(l.type) >= 0 && loan.value.trim()) l.loan = loan.value.trim();
    out.push(l);
  });
  return out;
}
function salSetupNet() {
  var g = salNum(document.getElementById('sal-set-gross').value);
  var lines = salSetupLines(), ask = lines.filter(function(l){ return l.ask; }).length;
  document.getElementById('sal-set-net').textContent = g > 0 ? 'Net to your bank: ' + fmtMoney(g + salLinesNet(lines)) + (ask ? ', before ' + ask + ' to fill in' : '') : '';
}
function salSetupAddLine(type) {
  document.getElementById('sal-set-lines').insertAdjacentHTML('beforeend', salLineHtml({ type: type }));
  var rows = document.querySelectorAll('#sal-set-lines .sal-setline'); rows[rows.length - 1].querySelector('.sal-xname').focus();
  salSetupNet();
}
function openSalarySetup(ri) {
  var s = ri ? salById(ri) : null;
  editingSalary = s ? { rowIndex: s.rowIndex, name: s.name } : null;
  document.getElementById('sal-set-title').textContent = s ? 'Edit salary' : 'Set up salary';
  document.getElementById('sal-set-name').value = s ? s.name : (salaryPlans.length ? '' : 'Salary');
  var own = accounts.filter(function(a){ return !a.linked && (a.currency || 'THB') === 'THB' && a.type !== 'credit'; });
  document.getElementById('sal-set-acct').innerHTML = own.map(function(a){ return '<option>' + recEsc(a.name) + '</option>'; }).join('');
  if (s) document.getElementById('sal-set-acct').value = s.account;
  else { var bank = own.filter(function(a){ return a.type === 'bank'; })[0]; if (bank) document.getElementById('sal-set-acct').value = bank.name; }
  document.getElementById('sal-set-day').value = s ? s.dayOfMonth : '';
  document.getElementById('sal-set-gross').value = s ? s.gross : '';
  var lines = s ? s.deductions : [{ type: 'Social Security' }, { type: 'Tax' }, { type: 'Provident fund' }];
  document.getElementById('sal-set-lines').innerHTML = lines.map(salLineHtml).join('');
  document.getElementById('sal-set-start').value = s ? s.startDate : todayStr();
  document.getElementById('sal-set-active').checked = s ? s.status === 'active' : true;
  document.getElementById('sal-set-del').style.display = s ? 'block' : 'none';
  salSetupNet();
  openModal('salary-modal');
}
function saveSalarySetup() {
  var name = document.getElementById('sal-set-name').value.trim();
  var gross = salNum(document.getElementById('sal-set-gross').value), day = parseInt(document.getElementById('sal-set-day').value);
  if (!name) { toast('Give it a name'); return; }
  if (!document.getElementById('sal-set-acct').value) { toast('Add a baht bank account first'); return; }
  if (!day || day < 1 || day > 31) { toast('Pay day must be 1-31'); return; }
  if (!(gross > 0)) { toast('Enter the gross salary'); return; }
  var payload = { action: 'setSalary', name: name, account: document.getElementById('sal-set-acct').value, dayOfMonth: day, gross: gross,
    deductions: salSetupLines(), startDate: document.getElementById('sal-set-start').value || todayStr(),
    status: document.getElementById('sal-set-active').checked ? 'active' : 'paused' };
  if (editingSalary) { payload.key = editingSalary.name; payload.rowIndex = editingSalary.rowIndex; }
  var btn = document.getElementById('sal-set-save'); btn.textContent = 'Saving…';
  api(payload).then(function(res) {
    btn.textContent = 'Save';
    if (res.ok) { salaryDrafts = {}; closeModal('salary-modal'); toast(editingSalary ? 'Salary updated' : 'Salary set up. It shows on the dashboard on pay day'); loadAll(); }
    else if (/Unknown action/.test(res.error || '')) toast('Update the backend first: it deploys from main automatically');
    else toast('Error: ' + (res.error || '?'));
  }).catch(function(){ btn.textContent = 'Save'; toast('Connection error'); });
}
function deleteSalarySetup() {
  if (!editingSalary || !confirm('Delete this salary? Salaries already added stay.')) return;
  api({ action: 'deleteSalary', key: editingSalary.name, rowIndex: editingSalary.rowIndex }).then(function(res) {
    if (res.ok) { closeModal('salary-modal'); toast('Deleted'); loadAll(); } else toast('Error: ' + (res.error || '?'));
  }).catch(function(){ toast('Connection error'); });
}

// ════════════════════════════════════════════
//  EDIT ONE DEDUCTION (from the transaction list). It is an Expenses row marked as a deduction: updateExpense keeps the mark.
// ════════════════════════════════════════════
function openEditDeduction(rowIndex) {
  var t = findTxn('deduction', rowIndex);
  if (!t) return;
  editingDeductionRow = rowIndex;
  document.getElementById('ded-amount').value = t.amount;
  document.getElementById('ded-date').value = t.date;
  document.getElementById('ded-type').innerHTML = t.category === PAID_BENEFIT ? '<option>' + PAID_BENEFIT + '</option>'
    : salTypeOptions(DEDUCTION_TYPES.indexOf(t.category) >= 0 ? t.category : 'Other deduction', false);
  document.getElementById('ded-hint').textContent = t.category === PAID_BENEFIT
    ? 'Paid by your company for you: there is an income entry of the same amount. Change both, so your balance stays right.'
    : 'Taken off your salary before it was paid. Not counted as spending.';
  document.getElementById('ded-note').value = t.note || '';
  document.getElementById('ded-acct').innerHTML = accounts.map(function(a){ return '<option>' + recEsc(a.name) + '</option>'; }).join('');
  document.getElementById('ded-acct').value = t.account;
  openModal('deduction-modal');
}
function saveDeduction() {
  var t = findTxn('deduction', editingDeductionRow), amt = salNum(document.getElementById('ded-amount').value);
  if (!t) return;
  if (!(amt > 0)) { toast('Enter the amount'); return; }
  var payload = { action: 'updateExpense', rowIndex: editingDeductionRow, id: t.id, amount: amt,
    date: document.getElementById('ded-date').value || t.date, category: document.getElementById('ded-type').value,
    note: document.getElementById('ded-note').value.trim(), account: document.getElementById('ded-acct').value,
    isRecurring: false, recurrencePeriod: '', projectId: '' };
  api(payload).then(function(res) {
    if (res.ok && res.queued) { closeModal('deduction-modal'); toast('Changed on this device — will sync when online'); refreshPending(); }
    else if (res.ok) { closeModal('deduction-modal'); toast('Updated!'); loadAll(); }
    else toast('Error: ' + (res.error || '?'));
  }).catch(function(){ toast('Connection error'); });
}
function deleteDeduction() {
  var t = findTxn('deduction', editingDeductionRow);
  if (!t || !confirm('Delete this deduction?')) return;
  api({ action: 'deleteExpense', rowIndex: editingDeductionRow, id: t.id }).then(function(res) {
    if (res.ok && res.queued) { closeModal('deduction-modal'); toast('Deleted on this device — will sync when online'); refreshPending(); }
    else if (res.ok) { closeModal('deduction-modal'); toast('Deleted'); loadAll(); }
    else toast('Error: ' + (res.error || '?'));
  }).catch(function(){ toast('Connection error'); });
}
