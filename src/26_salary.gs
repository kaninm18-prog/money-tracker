// ── SALARY ───────────────────────────────────────────────────
// A salary is set up once (Salary tab): the account it is paid into, the pay day, the gross amount and the
// deductions taken off before it is paid (tax, social security, provident fund, anything else). On each pay day the
// app shows a card with those numbers to check and change; addSalary then adds one Income row for the gross salary
// (category Salary) and one Expenses row per deduction, marked Kind = "deduction", all on the same date and account,
// so the account moves by exactly the net pay. Deductions are not spending: totals, budgets, trends, the category
// breakdown and suggestions leave them out (isDeduction). Like the AskAmount bills nothing is added by itself, and
// only the oldest pay day still waiting can be added or skipped.
// Besides deductions, a line can be more income: "Extra income" (paid with the salary: one more Income row) or a
// "Company-paid benefit" (e.g. the company pays the housing loan interest: taxed as income but never reaches the
// account, so it is added as an Income row and as a deduction of the same amount). A line saved without an amount
// (ask: true) changes every month: the card leaves it empty and it must be typed in before adding.

var DEDUCTION_TYPES = ["Tax", "Social Security", "Provident fund", "Other deduction"];
var EXTRA_INCOME = "Extra income", PAID_BENEFIT = "Company-paid benefit";
var KIND_COL = 13;                                        // Expenses.Kind
// A loan paid through the payroll (Arm's housing loan: the installment is an "Other deduction" and the interest the company
// pays is a "Company-paid benefit"). Such a line can name a loan in the Wealth Planner: its deduction row is then marked
// with that name (Expenses.Loan) and the part it is (Expenses.LoanPart: payment or interest), and _Export_LoanPayments
// lists those rows, so the Wealth Planner's monthly loan card is pre-filled from what payroll actually paid. The money
// here doesn't change: the rows are the same deductions as before, only marked.
var LOAN_TYPES = ["Other deduction", PAID_BENEFIT];
var LOAN_COL = 14;                                        // Expenses.Loan, then LoanPart
var LOAN_EXPORT_HEADER = ["Id", "Date", "Loan", "Part", "Amount"];

// One row of the Expenses sheet (the raw values) → is it a salary deduction?
function isDeduction(d) { return String(d[KIND_COL - 1] || "") === "deduction"; }

function isBlank(v) { return v === undefined || v === null || String(v).trim() === ""; }
function salaryLines(list) {
  var out = [];
  (Array.isArray(list) ? list : []).forEach(function(l) {
    if (!l) return;
    var type = DEDUCTION_TYPES.concat([EXTRA_INCOME, PAID_BENEFIT]).indexOf(String(l.type || "")) >= 0 ? String(l.type) : "Other deduction";
    var amt = round2(toFloat(l.amount));
    if (amt < 0) amt = 0;
    var o = { name: String(l.name || "").replace(/\s+/g, " ").trim().substring(0, 60), type: type, amount: amt };
    if (toBool(l.ask) || isBlank(l.amount)) o.ask = true;
    var loan = String(l.loan || "").replace(/\s+/g, " ").trim().substring(0, 60);
    if (loan && LOAN_TYPES.indexOf(type) >= 0) o.loan = loan;          // a Wealth Planner loan this line pays (see below)
    out.push(o);
  });
  return out;
}
// The lines as saved with the salary: one that is asked every time keeps no amount
function planLines(list) {
  return salaryLines(list).map(function(l){ if (l.ask) l.amount = 0; return l; });
}
// What the lines add to the pay that reaches the account (a benefit adds and takes off the same)
function linesNet(lines) {
  return lines.reduce(function(t, l){ return l.type === PAID_BENEFIT ? t : l.type === EXTRA_INCOME ? t + l.amount : t - l.amount; }, 0);
}
function parseLines(s) { try { return salaryLines(JSON.parse(String(s || "[]"))); } catch (e) { return []; } }

function salaryRow(d, ri) {
  return { rowIndex: ri, name: String(d[0] || ""), account: String(d[1] || "").trim(), dayOfMonth: parseInt(d[2]) || 1,
    gross: toFloat(d[3]), deductions: parseLines(d[4]), startDate: formatDate(d[5]), lastAdded: formatDate(d[6]),
    status: d[7] || "active" };
}
// The pay days still waiting, oldest first (recurringDue does the month walk for the recurring bills too)
function salaryPending(s, today) {
  if (s.status !== "active") return [];
  return recurringDue({ lastGenerated: s.lastAdded, startDate: s.startDate, dayOfMonth: s.dayOfMonth, frequency: "monthly" }, today)
    .dates.filter(function(x){ return x.counts; }).map(function(x){ return x.due; });
}

function getSalary() {
  var today = todayStr();
  var rows = sheetToRows(getSheet(SHEET.SALARY), salaryRow);
  rows.forEach(function(s){ s.pending = salaryPending(s, today); });
  return jsonResponse({ ok: true, salary: rows, types: DEDUCTION_TYPES });
}

// Add (no key) or change a salary. p: name, account, dayOfMonth, gross, deductions [{name,type,amount}], startDate,
// status; key (its name) + rowIndex to change one. Changing it never touches the rows already added.
function setSalary(p) {
  var name = cleanName(p.name), gross = round2(toFloat(p.gross));
  if (!name) return jsonResponse({ ok: false, error: "Give the salary a name" });
  if (!(gross > 0)) return jsonResponse({ ok: false, error: "Enter the gross salary" });
  var acc = null;
  sheetToRows(getSheet(SHEET.ACCOUNTS), accountFromRow).forEach(function(a){ if (String(a.name).trim() === String(p.account || "").trim()) acc = a; });
  if (!acc) return jsonResponse({ ok: false, error: "Choose the account it is paid into" });
  if (String(acc.currency || "THB") !== "THB") return jsonResponse({ ok: false, error: "A salary is entered in baht: choose a baht account" });
  if (acc.linked) return jsonResponse({ ok: false, error: "Choose a bank account, not a linked investment account" });
  var lines = planLines(p.deductions);
  if (gross + linesNet(lines) < -0.004) return jsonResponse({ ok: false, error: "The deductions are more than the salary" });
  var sh = getSheet(SHEET.SALARY), day = Math.min(31, Math.max(1, parseInt(p.dayOfMonth) || 1));
  var vals = [name, String(acc.name).trim(), day, gross, JSON.stringify(lines), p.startDate || todayStr()];
  var status = p.status === "paused" ? "paused" : "active";
  var row;
  if (p.key) {
    row = resolveByKey(SHEET.SALARY, p);
    if (!row) return staleResponse();
  } else {
    if (sheetToRows(sh, function(d){ return cleanName(d[0]).toLowerCase(); }).indexOf(name.toLowerCase()) >= 0)
      return jsonResponse({ ok: false, error: "There is already a salary with that name" });
    row = sh.getLastRow() + 1;
  }
  if (p.key && cleanName(p.key).toLowerCase() !== name.toLowerCase() &&
      sheetToRows(sh, function(d){ return cleanName(d[0]).toLowerCase(); }).indexOf(name.toLowerCase()) >= 0)
    return jsonResponse({ ok: false, error: "There is already a salary with that name" });
  sh.getRange(row, 6, 1, 2).setNumberFormat("@");
  sh.getRange(row, 1, 1, 6).setValues([vals]);
  sh.getRange(row, 8).setValue(status);
  return jsonResponse({ ok: true, rowIndex: row });
}

function deleteSalary(p) {
  var row = resolveByKey(SHEET.SALARY, p);
  if (!row) return staleResponse();
  getSheet(SHEET.SALARY).deleteRow(row);
  return jsonResponse({ ok: true });
}

// The salary for p (by its name), checked that p.dueDate is the oldest pay day still waiting → the salary, { error } or null
function salaryFor(p) {
  var row = resolveByKey(SHEET.SALARY, p);
  if (!row) return null;
  var s = salaryRow(getSheet(SHEET.SALARY).getRange(row, 1, 1, 8).getValues()[0], row);
  var pending = salaryPending(s, todayStr());
  if (!pending.length || pending[0] !== String(p.dueDate || "")) return { error: "That salary was already added, or isn't due yet. Pull to refresh." };
  return s;
}

// Add one pay day's salary, with the numbers as checked on the card. p: key, rowIndex, dueDate, gross,
// deductions [{name,type,amount,ask}] (all of the salary's lines, extra income and benefits too), extras
// [{name,amount,type}] (one-off income, e.g. overtime, or a one-off benefit: never remembered),
// remember (true: these gross and deduction amounts become the salary's from now on), id (the app's client id:
// the gross Income row gets it, the others id-X1…, id-D1…; a resend after a lost answer finds it and adds nothing).
function addSalary(p) {
  ensureRowIds(SHEET.INCOME);
  if (p.id && idExists(SHEET.INCOME, p.id)) return jsonResponse({ ok: true, duplicate: true, id: p.id });
  var s = salaryFor(p);
  if (!s) return staleResponse();
  if (s.error) return jsonResponse({ ok: false, error: s.error });
  var gross = round2(toFloat(p.gross));
  if (!(gross > 0)) return jsonResponse({ ok: false, error: "Enter the gross salary" });
  var empty = (Array.isArray(p.deductions) ? p.deductions : []).filter(function(l){ return l && isBlank(l.amount); })[0];
  if (empty) return jsonResponse({ ok: false, error: "Enter the amount for " + (empty.name || empty.type || "every line") + " (0 if none)" });
  var oneOff = salaryLines(p.extras).map(function(x){ if (x.type !== PAID_BENEFIT) x.type = EXTRA_INCOME; return x; });
  var planned = withLoans(salaryLines(p.deductions), s.deductions);   // the card doesn't send the loan names: keep the saved ones
  var all = planned.concat(oneOff).filter(function(l){ return l.amount > 0; });
  var extras = all.filter(function(l){ return l.type === EXTRA_INCOME || l.type === PAID_BENEFIT; });
  var lines = all.filter(function(l){ return l.type !== EXTRA_INCOME; });
  var net = gross + linesNet(all);
  if (net < -0.004) return jsonResponse({ ok: false, error: "The deductions are more than the pay" });
  var id = String(p.id || newId("I")), date = String(p.dueDate);
  var incSh = getSheet(SHEET.INCOME), expSh = getSheet(SHEET.EXPENSES);
  ensureRowIds(SHEET.EXPENSES);
  var inc = [[date, gross, "Salary", s.name, s.account, "", "", id]];
  extras.forEach(function(x, k){ inc.push([date, x.amount, "Salary", s.name + " · " + (x.name || x.type), s.account, "", "", id + "-X" + (k + 1)]); });
  incSh.getRange(incSh.getLastRow() + 1, 1, inc.length, 8).setValues(inc);
  if (lines.length) {
    var now = Date.now();
    var anyLoan = lines.some(function(l){ return l.loan; });
    var exp = lines.map(function(l, k) {
      var row = [date, l.amount, l.type, l.name || l.type, s.account, "FALSE", "", "", "", "", id + "-D" + (k + 1), now, "deduction"];
      if (anyLoan) row.push(l.loan || "", l.loan ? (l.type === PAID_BENEFIT ? "interest" : "payment") : "");
      return row;
    });
    ensureHeaders(expSh, 12, ["CreatedAt", "Kind"]);
    if (anyLoan) ensureHeaders(expSh, LOAN_COL, ["Loan", "LoanPart"]);
    expSh.getRange(expSh.getLastRow() + 1, 1, exp.length, exp[0].length).setValues(exp);
  }
  var sh = getSheet(SHEET.SALARY);
  sh.getRange(s.rowIndex, 7).setNumberFormat("@");
  sh.getRange(s.rowIndex, 7).setValue(date);
  if (toBool(p.remember)) sh.getRange(s.rowIndex, 4, 1, 2).setValues([[gross, JSON.stringify(planLines(planned))]]);
  if (lines.some(function(l){ return l.loan; })) { try { writeLoanPayments(); } catch (e) {} }   // the export is also rebuilt on every load
  return jsonResponse({ ok: true, id: id, net: round2(net) });
}

// A pay day with no salary (unpaid leave, a job change): pass it without adding anything.
function skipSalary(p) {
  var s = salaryFor(p);
  if (!s) return staleResponse();
  if (s.error) return jsonResponse({ ok: false, error: s.error });
  var sh = getSheet(SHEET.SALARY);
  sh.getRange(s.rowIndex, 7).setNumberFormat("@");
  sh.getRange(s.rowIndex, 7).setValue(String(p.dueDate));
  return jsonResponse({ ok: true });
}

// The saved loan name of each line, for lines sent without one (matched by name and type)
function withLoans(lines, saved) {
  return lines.map(function(l) {
    if (l.loan || LOAN_TYPES.indexOf(l.type) < 0) return l;
    var m = (saved || []).filter(function(x){ return x.loan && x.type === l.type && x.name === l.name; })[0];
    if (m) l.loan = m.loan;
    return l;
  });
}
// _Export_LoanPayments → Id | Date | Loan | Part | Amount: every salary deduction marked with a loan (rebuilt whole, read by
// the Wealth Planner). Returns how many rows, or -1 when nothing is marked and the tab was never made.
function writeLoanPayments() {
  var rows = [LOAN_EXPORT_HEADER];
  ensureRowIds(SHEET.EXPENSES);
  sheetValues(getSheet(SHEET.EXPENSES)).slice(1).forEach(function(d) {
    var loan = String(d[LOAN_COL - 1] || "").trim();
    if (!loan || !isDeduction(d)) return;
    rows.push([String(d[10] || ""), formatDate(d[0]), loan, String(d[LOAN_COL] || "payment"), round2(toFloat(d[1]))]);
  });
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (rows.length === 1 && !ss.getSheetByName(SHEET.LOAN_PAYMENTS)) return -1;
  var sh = getSheet(SHEET.LOAN_PAYMENTS);
  sh.clearContents();
  sh.getRange(1, 2, rows.length, 1).setNumberFormat("@");    // dates stay plain text
  sh.getRange(1, 1, rows.length, 5).setValues(rows);
  sh.getRange(1, 1, 1, 5).setFontWeight("bold");
  return rows.length - 1;
}
