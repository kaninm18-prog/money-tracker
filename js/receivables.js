// Money Tracker — Receivables (advances, work expenses) and their repayments.
// Loaded as a plain <script> (not a module): functions are global so onclick="..." handlers work.
// (Split out of js/projects.js on 2026-12-18; the code is unchanged.)

// ════════════════════════════════════════════
//  RECEIVABLES
// ════════════════════════════════════════════
var activeRecvFilter = 'pending';

function setRecvTab(tab) {
  activeRecvFilter = tab;
  ['pending','settled'].forEach(function(t){
    document.getElementById('recv-tab-'+t).classList.toggle('active', t===tab);
  });
  renderReceivables();
}

function recvNums(r) {
  var returned = r.returned !== undefined ? r.returned : (r.status === 'settled' ? r.amount : 0);
  var left = r.left !== undefined ? r.left : (r.status === 'settled' ? 0 : r.amount);
  return { returned: returned, left: left, pct: r.amount ? Math.min(100, Math.round(returned / r.amount * 100)) : 0 };
}

function renderReceivables() {
  var filtered = receivables.filter(function(r){ return r.status === activeRecvFilter; });
  var html = '';
  if (!filtered.length) {
    var emptyMsg = activeRecvFilter==='pending' ? 'No pending receivables 🎉' : 'No settled receivables yet';
    html = '<div class="empty"><div class="empty-icon">🤝</div><p>'+emptyMsg+'</p></div>';
  } else {
    var tAmt = 0, tRet = 0, tLeft = 0;
    filtered.forEach(function(r){ var n = recvNums(r); tAmt += r.amount; tRet += n.returned; tLeft += n.left; });
    html += '<div style="font-size:0.8rem;font-weight:700;color:var(--income-color);text-align:right;margin-bottom:8px">' +
      (activeRecvFilter==='pending'
        ? 'Left to receive: '+fmtMoney(tLeft)+' <span style="font-weight:500;color:var(--text2)">· returned '+fmtMoney(tRet)+' of '+fmtMoney(tAmt)+'</span>'
        : 'Total: '+fmtMoney(tAmt)) + '</div>';
    filtered.forEach(function(r) {
      // For advance: counterparty = who owes you. For work: reimbursedBy = who reimburses.
      var n = recvNums(r);
      var displayName = r.type === 'work' ? (r.reimbursedBy || '—') : (r.counterparty || '—');
      var subInfo = r.type === 'work'
        ? (r.counterparty ? 'Paid for: ' + r.counterparty : '')
        : (r.reimbursedBy ? 'Reimbursed by: ' + r.reimbursedBy : '');
      var acctInfo = r.account ? ' · ' + r.account : '';
      var reps = (r.repayments || []).slice().sort(function(a,b){ return (a.date||'').localeCompare(b.date||''); });
      var repHtml = reps.length ? '<div class="recv-reps">' + reps.map(function(rp){
        return '<div class="recv-rep"><span>'+fmtDate(rp.date)+'</span><span>'+(rp.account||'')+(rp.note?' · '+rp.note:'')+'</span>' +
          '<span class="rp-amt">+'+fmtMoney(rp.amount)+'</span>' +
          '<button title="Remove" onclick="deleteRepayment('+rp.rowIndex+')">✕</button></div>';
      }).join('') + '</div>' : '';
      var isPending = r.status === 'pending';
      html += '<div class="recv-item">' +
        '<div class="recv-icon">'+(r.type==='work'?'💼':'🤝')+'</div>' +
        '<div class="recv-info">' +
          '<div class="recv-counterparty">'+displayName+'</div>' +
          '<div class="recv-note">'+(r.note||'—')+'</div>' +
          '<div class="recv-meta">'+fmtDate(r.date)+(subInfo?' · '+subInfo:'')+acctInfo+'</div>' +
          '<div class="recv-progress"><div style="width:'+n.pct+'%"></div></div>' +
          '<div class="recv-nums"><span>Returned <b>'+fmtMoney(n.returned)+'</b></span><span>Left <b>'+fmtMoney(n.left)+'</b></span></div>' +
          repHtml +
          (!isPending ? '<div style="font-size:0.72rem;color:var(--text2);margin-top:4px">Settled '+fmtDate(r.settledDate)+'</div>' : '') +
          '<div class="recv-btn-row">' +
            (isPending ? '<button class="recv-settle-btn" onclick="openRepayment('+r.rowIndex+')">+ Repayment</button>' : '') +
            (isPending ? '<button class="recv-settle-btn" style="background:var(--text2)" onclick="settleReceivable('+r.rowIndex+')">✓ Settle rest</button>' : '') +
            '<button class="recv-settle-btn" style="background:var(--text2)" onclick="openEditReceivable('+r.rowIndex+')">✏️ Edit</button>' +
          '</div>' +
          '<button class="recv-del-btn" onclick="deleteReceivable('+r.rowIndex+')">🗑️ Delete</button>' +
        '</div>' +
        '<div class="recv-right"><div class="recv-amount">'+fmtMoney(isPending ? n.left : r.amount)+'</div>' +
          (isPending && n.returned > 0 ? '<div style="font-size:0.68rem;color:var(--text2)">of '+fmtMoney(r.amount)+'</div>' : '') +
          '<div class="recv-status '+r.status+'">'+r.status+'</div></div>' +
      '</div>';
    });
  }
  document.getElementById('receivables-list').innerHTML = html;
}

var repayingRow = null;
function openRepayment(rowIndex) {
  var r = receivables.find(function(x){ return x.rowIndex === rowIndex; });
  if (!r) return;
  repayingRow = r;
  var n = recvNums(r);
  document.getElementById('rp-summary').textContent = (r.counterparty || r.reimbursedBy || 'Receivable') + ' — returned ' + fmtMoney(n.returned) + ' of ' + fmtMoney(r.amount) + ', left ' + fmtMoney(n.left);
  document.getElementById('rp-amount').value = n.left;
  var sel = document.getElementById('rp-account');
  sel.innerHTML = sortedAccounts().map(function(a){ return '<option value="'+escQ(a.name)+'">'+acctIcon(a.type)+' '+a.name+'</option>'; }).join('');
  sel.value = r.account || (accounts[0] ? accounts[0].name : '');
  document.getElementById('rp-date').value = todayStr();
  document.getElementById('rp-note').value = '';
  openModal('repay-modal');
  setTimeout(function(){ document.getElementById('rp-amount').focus(); }, 300);
}

function saveRepayment() {
  if (!repayingRow) return;
  var n = recvNums(repayingRow);
  var amount = parseFloat(document.getElementById('rp-amount').value);
  if (!amount || amount <= 0) { toast('Enter a valid amount'); return; }
  if (amount > n.left + 0.005) { toast('More than what is left (' + fmtMoney(n.left) + ')'); return; }
  var payload = { action: 'addRepayment', receivableId: repayingRow.id, rowIndex: repayingRow.rowIndex, amount: amount,
    account: document.getElementById('rp-account').value, date: document.getElementById('rp-date').value || todayStr(),
    note: document.getElementById('rp-note').value.trim() };
  var btn = document.getElementById('save-rp-btn'); btn.textContent = 'Saving…';
  api(payload).then(function(res){
    btn.textContent = 'Save Repayment';
    if (res.ok) { closeModal('repay-modal'); toast(res.settled ? 'Fully repaid — settled ✓' : 'Repayment saved'); loadAll(); }
    else { toast(/Unknown action/i.test(res.error||'') ? 'Update Code.gs in Apps Script and redeploy first' : 'Error: '+(res.error||'?')); }
  }).catch(function(){ btn.textContent = 'Save Repayment'; toast('Connection error'); });
}

function deleteRepayment(rowIndex) {
  if (!confirm('Remove this repayment?')) return;
  api({action:'deleteRepayment', rowIndex:rowIndex, id:repaymentId(rowIndex)}).then(function(res){
    if (res.ok) { toast('Repayment removed'); loadAll(); }
    else { toast('Error: '+(res.error||'?')); }
  });
}

function openReceivableForm(rowIndex) {
  closeModal('chooser-modal');
  editingReceivableRow = rowIndex || null;
  document.getElementById('receivable-modal-title').textContent = rowIndex ? 'Edit Receivable' : 'Add Receivable';
  document.getElementById('save-recv-btn').textContent          = rowIndex ? 'Update Receivable' : 'Save Receivable';
  document.getElementById('delete-recv-btn').style.display      = rowIndex ? 'block' : 'none';
  // Populate account dropdown
  var acctSel = document.getElementById('fr-recv-account');
  acctSel.innerHTML = '<option value="">— Select account —</option>';
  sortedAccounts().forEach(function(a){ acctSel.innerHTML += '<option value="'+a.name+'">'+acctIcon(a.type)+' '+a.name+'</option>'; });
  if (rowIndex) {
    var r = receivables.find(function(x){ return x.rowIndex===rowIndex; });
    if (r) {
      document.getElementById('fr-amount').value       = r.amount;
      document.getElementById('fr-counterparty').value = r.counterparty || '';
      document.getElementById('fr-reimbursedby').value = r.reimbursedBy || 'PTTEP';
      document.getElementById('fr-note').value         = r.note || '';
      document.getElementById('fr-date').value         = r.date || todayStr();
      acctSel.value = r.account || '';
      var isWork = r.type === 'work';
      document.querySelectorAll('#recv-type-grid .acct-option').forEach(function(el,i){ el.classList.toggle('selected', isWork ? i===1 : i===0); });
      document.getElementById('fr-counterparty-group').style.display = isWork ? 'none' : 'block';
      document.getElementById('fr-reimb-group').style.display        = isWork ? 'block' : 'none';
    }
  } else {
    document.getElementById('fr-amount').value       = '';
    document.getElementById('fr-counterparty').value = '';
    document.getElementById('fr-reimbursedby').value = 'PTTEP';
    document.getElementById('fr-note').value         = '';
    document.getElementById('fr-date').value         = todayStr();
    acctSel.value = '';
    document.querySelectorAll('#recv-type-grid .acct-option').forEach(function(el,i){ el.classList.toggle('selected',i===0); });
    document.getElementById('fr-counterparty-group').style.display = 'block';
    document.getElementById('fr-reimb-group').style.display = 'none';
  }
  openModal('receivable-modal');
}

function openEditReceivable(rowIndex) { openReceivableForm(rowIndex); }

function selectRecvType(el, type) {
  document.querySelectorAll('#recv-type-grid .acct-option').forEach(function(x){ x.classList.remove('selected'); });
  el.classList.add('selected');
  document.getElementById('fr-counterparty-group').style.display = type==='advance' ? 'block' : 'none';
  document.getElementById('fr-reimb-group').style.display        = type==='work'    ? 'block' : 'none';
}

function saveReceivable() {
  var amount = parseFloat(document.getElementById('fr-amount').value);
  if (!amount || amount<=0) { toast('Enter a valid amount'); return; }
  var typeEls = document.querySelectorAll('#recv-type-grid .acct-option.selected');
  var type = typeEls.length ? (typeEls[0].textContent.includes('Work') ? 'work' : 'advance') : 'advance';
  var account = document.getElementById('fr-recv-account').value;
  // Only send the field relevant to each type; clear the other
  var counterparty = type === 'advance' ? document.getElementById('fr-counterparty').value.trim() : '';
  var reimbursedBy = type === 'work'    ? document.getElementById('fr-reimbursedby').value.trim() : '';
  var payload = {
    action: editingReceivableRow ? 'updateReceivable' : 'addReceivable',
    amount: amount, type: type,
    counterparty: counterparty,
    reimbursedBy: reimbursedBy,
    note: document.getElementById('fr-note').value.trim(),
    date: document.getElementById('fr-date').value || todayStr(),
    account: account
  };
  if (editingReceivableRow) { payload.rowIndex = editingReceivableRow; var rv0 = recvById(editingReceivableRow); payload.id = rv0 ? rv0.id : ''; }
  document.getElementById('save-recv-btn').textContent = 'Saving…';
  api(payload).then(function(res){
    if (res.ok) {
      closeModal('receivable-modal');
      toast(editingReceivableRow ? 'Updated!' : 'Receivable saved!');
      // Refresh receivables + accounts (balance affected by pending receivable)
      Promise.all([
        api({action:'getReceivables'}),
        api({action:'getAccounts'})
      ]).then(function(results){
        if (results[0].ok) { receivables = results[0].receivables; renderReceivables(); }
        if (results[1].ok) { accounts = results[1].accounts; totalBalance = results[1].totalBalance; renderAccountCards(); renderAccountsPage(); }
      });
    } else { toast('Error: '+res.error); }
    document.getElementById('save-recv-btn').textContent = editingReceivableRow ? 'Update Receivable' : 'Save Receivable';
  });
}

function deleteCurrentReceivable() {
  if (!editingReceivableRow || !confirm('Delete this receivable?')) return;
  api({action:'deleteReceivable', rowIndex:editingReceivableRow, id:(recvById(editingReceivableRow)||{}).id||''}).then(function(res){
    if (res.ok) { closeModal('receivable-modal'); toast('Deleted'); api({action:'getReceivables'}).then(function(r){ if(r.ok){ receivables=r.receivables; renderReceivables(); } }); }
    else { toast('Error: '+res.error); }
  });
}

function settleReceivable(rowIndex) {
  var r = receivables.find(function(x){ return x.rowIndex === rowIndex; });
  var n = r ? recvNums(r) : null;
  var msg = n && n.returned > 0
    ? 'Mark the remaining ' + fmtMoney(n.left) + ' as received' + (r.account ? ' into ' + r.account : '') + '?'
    : 'Mark this as settled (money received)?';
  if (!confirm(msg)) return;
  api({action:'settleReceivable', rowIndex:rowIndex, id: r ? r.id : '', settledDate:todayStr(), account: r ? r.account : ''}).then(function(res){
    if (res.ok) { toast('Marked as settled ✓'); loadAll(); }
    else { toast('Error: '+res.error); }
  });
}

function deleteReceivable(rowIndex) {
  if (!confirm('Delete this receivable?')) return;
  api({action:'deleteReceivable', rowIndex:rowIndex, id:(recvById(rowIndex)||{}).id||''}).then(function(res){
    if (res.ok) { toast('Deleted'); api({action:'getReceivables'}).then(function(r){ if(r.ok){ receivables=r.receivables; renderReceivables(); } }); }
    else { toast('Error: '+res.error); }
  });
}
