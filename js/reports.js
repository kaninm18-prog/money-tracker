// Money Tracker — Year in Review and Excel export.
// Loaded as a plain <script> (not a module): functions are global so onclick="..." handlers work.

// ════════════════════════════════════════════
//  ANNUAL SUMMARY
// ════════════════════════════════════════════
function showAnnualSummary(year) {
  annualSummaryYear = year || viewYear;
  document.getElementById('annual-year-label').textContent = annualSummaryYear;
  document.getElementById('annual-summary-content').innerHTML = '<div class="loading-wrap"><div class="spinner"></div></div>';
  var overlay = document.getElementById('annual-summary-modal');
  overlay.classList.add('open');
  overlay.onclick = function(e){ if(e.target===overlay){ closeAnnualSummary(); } };
  fetchAndRenderAnnualSummary();
}

function closeAnnualSummary() {
  document.getElementById('annual-summary-modal').classList.remove('open');
}

function changeAnnualYear(d) {
  annualSummaryYear += d;
  document.getElementById('annual-year-label').textContent = annualSummaryYear;
  document.getElementById('annual-summary-content').innerHTML = '<div class="loading-wrap"><div class="spinner"></div></div>';
  fetchAndRenderAnnualSummary();
}

function fetchAndRenderAnnualSummary() {
  api({action:'getAnnualSummary', year:annualSummaryYear}).then(function(res){
    if (!res.ok) { document.getElementById('annual-summary-content').innerHTML = '<div class="empty"><p>Could not load data</p></div>'; return; }
    renderAnnualSummaryContent(res);
  }).catch(function(){
    document.getElementById('annual-summary-content').innerHTML = '<div class="empty"><p>Connection error</p></div>';
  });
}

function renderAnnualSummaryContent(res) {
  var totalInc = res.totalIncome || 0;
  var totalExp = res.totalExpenses || 0;
  var totalDed = res.totalDeductions || 0;        // salary deductions: taken off before the surplus, not spending
  var surplus = totalInc - totalDed - totalExp;
  var savingsRate = totalInc - totalDed > 0 ? Math.round(surplus / (totalInc - totalDed) * 100) : 0;
  var monthly = res.monthly || [];
  var catBreakdown = res.categories || res.categoryBreakdown || [];
  monthly.forEach(function(m){ if (m.expenses === undefined) m.expenses = (m.regularExpenses||0) + (m.projectExpenses||0); });
  var maxVal = 0;
  monthly.forEach(function(m){ if((m.income||0)>maxVal) maxVal=m.income; if((m.expenses||0)>maxVal) maxVal=m.expenses; });
  if (maxVal === 0) maxVal = 1;
  var shortMonths = ['J','F','M','A','M','J','J','A','S','O','N','D'];
  var barsHtml = monthly.map(function(m, i){
    var incH = Math.round((m.income||0)/maxVal*76);
    var expH = Math.round((m.expenses||0)/maxVal*76);
    return '<div class="month-bar-group"><div class="month-bar-pair"><div class="month-bar-inc" style="height:'+incH+'px"></div><div class="month-bar-exp" style="height:'+expH+'px"></div></div><div class="month-bar-lbl">'+(shortMonths[i]||'')+'</div></div>';
  }).join('');
  var catHtml = catBreakdown.slice(0,8).map(function(c){
    var pct = totalExp > 0 ? Math.round((c.amount||0)/totalExp*100) : 0;
    return '<div class="annual-cat-row" style="cursor:pointer" onclick="openCategoryDetail(\''+escQ(c.category||'Other')+'\')"><div class="annual-cat-icon">'+catIcon(c.category)+'</div><div class="annual-cat-name">'+escQ(c.category||'Other')+'</div><div class="annual-cat-pct">'+pct+'%</div><div class="annual-cat-amt">'+fmtMoney(c.amount||0)+'</div></div>';
  }).join('');
  var dedHtml = totalDed > 0 ? '<div class="card" style="margin-bottom:12px"><div class="card-title">Salary deductions</div>' +
    (res.deductions || []).map(function(c){
      return '<div class="annual-cat-row"><div class="annual-cat-icon">'+dedIcon(c.category)+'</div><div class="annual-cat-name">'+recEsc(c.category)+'</div><div class="annual-cat-pct"></div><div class="annual-cat-amt">'+fmtMoney(c.amount)+'</div></div>';
    }).join('') +
    '<div class="balance-mode-desc" style="margin-top:6px">'+fmtMoney(totalDed)+' taken off your pay before it reached you. Income above is before these; the savings rate is of your take-home pay ('+fmtMoney(totalInc - totalDed)+').</div></div>' : '';
  var srColor = savingsRate >= 20 ? 'var(--income-color)' : savingsRate >= 0 ? 'var(--transfer-color)' : 'var(--expense-color)';
  var html = '<div class="savings-rate-hero"><div class="savings-rate-pct">'+savingsRate+'%</div><div class="savings-rate-label">Savings Rate</div></div>' +
    '<div class="annual-metric-grid"><div class="annual-metric"><div class="annual-metric-val" style="color:var(--income-color)">'+fmtMoney(totalInc)+'</div><div class="annual-metric-label">Total Income</div></div><div class="annual-metric"><div class="annual-metric-val" style="color:var(--expense-color)">'+fmtMoney(totalExp)+'</div><div class="annual-metric-label">Total Expenses</div></div><div class="annual-metric"><div class="annual-metric-val" style="color:'+(surplus>=0?'var(--income-color)':'var(--expense-color)')+'">'+fmtMoney(surplus)+'</div><div class="annual-metric-label">'+(surplus>=0?'Surplus':'Deficit')+'</div></div><div class="annual-metric"><div class="annual-metric-val" style="color:'+srColor+'">'+savingsRate+'%</div><div class="annual-metric-label">Saved</div></div></div>' +
    '<div class="card" style="margin-bottom:12px"><div class="card-title">Month by Month</div><div style="display:flex;gap:10px;font-size:0.68rem;color:var(--text2);margin-bottom:6px"><span style="color:var(--income-color)">▌ Income</span><span style="color:var(--expense-color)">▌ Expenses</span></div><div class="month-bars">'+barsHtml+'</div></div>' +
    dedHtml +
    '<div class="card"><div class="card-title">Category Breakdown</div>'+(catHtml || '<div class="empty" style="padding:20px"><p>No expense data</p></div>')+'</div>';
  document.getElementById('annual-summary-content').innerHTML = html;
}

// ════════════════════════════════════════════
//  EXPORT TO EXCEL
// ════════════════════════════════════════════
function exportMonth() {
  if (typeof XLSX === 'undefined') { toast('SheetJS not loaded'); return; }
  var txnRows = [['Date','Type','Category','Amount','Account','Note']];
  transactions.forEach(function(t){
    txnRows.push([t.date||'',t.type||'',t.type==='transfer'?'Transfer':(t.category||''),t.amount||0,t.type==='transfer'?(t.fromAccount+' → '+t.toAccount):(t.account||''),t.note||'']);
  });
  var acctRows = [['Account','Type','Balance']];
  accounts.forEach(function(a){ acctRows.push([a.name, a.type, a.balance||0]); });
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(txnRows), 'Transactions');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(acctRows), 'Accounts');
  var fname = 'MoneyTracker_'+viewYear+'_'+pad(viewMonth)+'.xlsx';
  XLSX.writeFile(wb, fname);
  toast('Exported: '+fname);
}

function exportYear() {
  if (typeof XLSX === 'undefined') { toast('SheetJS not loaded'); return; }
  toast('Fetching year data…');
  api({action:'getAnnualSummary', year:viewYear}).then(function(res){
    var summaryRows = [['Month','Income','Deductions','Expenses','Net']];
    if (res.ok && res.monthly) {
      res.monthly.forEach(function(m, i){ var ex = m.expenses !== undefined ? m.expenses : (m.regularExpenses||0) + (m.projectExpenses||0); summaryRows.push([MONTH_NAMES[i], m.income||0, m.deductions||0, ex, (m.income||0)-(m.deductions||0)-ex]); });
    }
    var txnRows = [['Date','Type','Category','Amount','Account','Note']];
    transactions.forEach(function(t){
      txnRows.push([t.date||'',t.type||'',t.type==='transfer'?'Transfer':(t.category||''),t.amount||0,t.type==='transfer'?(t.fromAccount+' → '+t.toAccount):(t.account||''),t.note||'']);
    });
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(txnRows), 'Transactions');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Monthly Summary');
    var fname = 'MoneyTracker_'+viewYear+'.xlsx';
    XLSX.writeFile(wb, fname);
    toast('Exported: '+fname);
  }).catch(function(){ toast('Export failed'); });
}

// ════════════════════════════════════════════
//  CATEGORY DETAIL — tap a category (dashboard, year review): every expense in it across all months, the total
//  per month, and this month against the usual month (backend getCategoryDetail). Project expenses are listed,
//  marked, but kept out of the numbers, as on the dashboard.
// ════════════════════════════════════════════
var categoryDetail = null;        // last getCategoryDetail answer (cleared on lock, like the other data)
function openCategoryDetail(name) {
  categoryDetail = null;
  closeAnnualSummary();               // opened from the year review: it sits above the modals
  document.getElementById('cd-title').textContent = catIcon(name) + ' ' + name;
  document.getElementById('cd-body').innerHTML = '<div class="loading-wrap"><div class="spinner"></div></div>';
  openModal('category-detail-modal');
  api({ action: 'getCategoryDetail', name: name }).then(function(res) {
    if (!res || !res.ok) {
      document.getElementById('cd-body').innerHTML = '';
      toast(res && /Unknown action/.test(res.error || '') ? 'Redeploy Apps Script to see category details' : 'Error: ' + ((res && res.error) || '?'));
      return;
    }
    categoryDetail = res;
    renderCategoryDetail();
  }).catch(function() { document.getElementById('cd-body').innerHTML = ''; toast('Category details need a connection'); });
}
function cdMonthName(ym) { return MONTH_NAMES[parseInt(ym.substring(5, 7), 10) - 1] + ' ' + ym.substring(0, 4); }
function renderCategoryDetail() {
  var d = categoryDetail, el = document.getElementById('cd-body');
  if (!d || !el) return;
  if (!d.expenses.length) { el.innerHTML = '<div class="empty"><div class="empty-icon">📭</div><p>Nothing spent in this category yet.</p></div>'; return; }
  // this month against the usual month
  var diff = d.thisMonth - d.average, pct = d.average > 0 ? Math.round(diff / d.average * 100) : 0;
  var cmp = !d.averageMonths ? 'First month with this category'
    : Math.abs(diff) < 0.5 ? 'Same as the usual month'
    : (diff > 0 ? '▲ ' : '▼ ') + fmtMoney(Math.abs(diff)) + (d.average > 0 ? ' (' + (diff > 0 ? '+' : '−') + Math.abs(pct) + '%)' : '') + (diff > 0 ? ' more' : ' less') + ' than usual';
  var html = '<div class="cd-sum">' +
    '<div class="cd-stat"><div class="l">This month</div><div class="v">' + fmtMoney(d.thisMonth) + '</div></div>' +
    '<div class="cd-stat"><div class="l">Usual month</div><div class="v">' + (d.averageMonths ? fmtMoney(d.average) : '—') + '</div>' +
      '<div class="s">' + (d.averageMonths ? 'average of ' + d.averageMonths + ' month' + (d.averageMonths === 1 ? '' : 's') : '') + '</div></div></div>' +
    '<div class="cd-cmp ' + (diff > 0.5 && d.averageMonths ? 'up' : diff < -0.5 && d.averageMonths ? 'down' : '') + '">' + cmp + '</div>';
  // the last 12 months as bars (oldest → newest), so the pattern shows at a glance
  var byM = {}; d.months.forEach(function(m){ byM[m.month] = m.amount; });
  var now = new Date(), bars = [], max = 0;
  for (var k = 11; k >= 0; k--) {
    var dt = new Date(now.getFullYear(), now.getMonth() - k, 1), ym = dt.getFullYear() + '-' + pad(dt.getMonth() + 1), v = byM[ym] || 0;
    bars.push({ ym: ym, v: v, m: SHORT_MON[dt.getMonth()] }); if (v > max) max = v;
  }
  html += '<div class="card-title" style="margin-top:12px">Last 12 months</div><div class="cd-bars">' + bars.map(function(b) {
    return '<div class="cd-bar" title="' + cdMonthName(b.ym) + ': ' + fmtMoney(b.v) + '"><div class="cd-bar-fill" style="height:' + (max ? Math.max(b.v ? 3 : 0, Math.round(b.v / max * 64)) : 0) + 'px;background:' + catColor(d.category, expCategories) + '"></div><div class="cd-bar-m">' + b.m.charAt(0) + '</div></div>';
  }).join('') + '</div>';
  html += '<div class="balance-mode-desc" style="margin-top:6px">' + d.count + ' expense' + (d.count === 1 ? '' : 's') + ' · ' + fmtMoney(d.total) + ' in total' +
    (d.projectCount ? ' · plus ' + fmtMoney(d.projectTotal) + ' in projects (' + d.projectCount + '), not counted above' : '') + '</div>';
  // every month with spending, then every expense (tap one to edit it)
  html += '<div class="card-title" style="margin-top:12px">By month</div>' + d.months.map(function(m) {
    return '<div class="pd-row"><span>' + cdMonthName(m.month) + '</span><span><b>' + fmtMoney(m.amount) + '</b></span></div>';
  }).join('');
  html += '<div class="card-title" style="margin-top:14px">Expenses</div>';
  var cur = '';
  d.expenses.forEach(function(t) {
    var ym = t.date.substring(0, 7);
    if (ym !== cur) { cur = ym; html += '<div class="txn-date-header"><span>' + cdMonthName(ym) + '</span></div>'; }
    html += txnHtml(t).replace('onclick="openEditExpense(', 'onclick="closeModal(\'category-detail-modal\');openEditExpense(');
  });
  el.innerHTML = html;
}
