// ── SALARY ───────────────────────────────────────────────────
// A salary is set up once (Salary tab): the account it is paid into, the pay day, the gross amount and the
// deductions taken off before it is paid (tax, social security, provident fund, anything else). On each pay day the
// app shows a card with those numbers to check and change; addSalary then adds one Income row for the gross salary
// (category Salary) and one Expenses row per deduction, marked Kind = "deduction", all on the same date and account,
// so the account moves by exactly the net pay. Deductions are not spending: totals, budgets, trends, the category
// breakdown and suggestions leave them out (isDeduction). Like the AskAmount bills nothing is added by itself, and
// only the oldest pay day still waiting can be added or skipped.

var DEDUCTION_TYPES = ["Tax", "Social Security", "Provident fund", "Other deduction"];
var KIND_COL = 13;                                        // Expenses.Kind

// One row of the Expenses sheet (the raw values) → is it a salary deduction?
function isDeduction(d) { return String(d[KIND_COL - 1] || "") === "deduction"; }

function salaryLines(list) {
  var out = [];
  (Array.isArray(list) ? list : []).forEach(function(l) {
    if (!l) return;
    var type = DEDUCTION_TYPES.indexOf(String(l.type || "")) >= 0 ? String(l.type) : "Other deduction";
    var amt = round2(toFloat(l.amount));
    if (amt < 0) amt = 0;
    out.push({ name: String(l.name || "").replace(/\s+/g, " ").trim().substring(0, 60), type: type, amount: amt });
  });
  return out;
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
  var lines = salaryLines(p.deductions), total = lines.reduce(function(s, l){ return s + l.amount; }, 0);
  if (total > gross) return jsonResponse({ ok: false, error: "The deductions are more than the salary" });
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
// deductions [{name,type,amount}], extras [{name,amount}] (one-off income, e.g. overtime: more Income rows),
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
  var lines = salaryLines(p.deductions).filter(function(l){ return l.amount > 0; });
  var extras = (Array.isArray(p.extras) ? p.extras : []).map(function(x) {
    return { name: String((x && x.name) || "").replace(/\s+/g, " ").trim().substring(0, 60), amount: round2(toFloat(x && x.amount)) };
  }).filter(function(x){ return x.amount > 0; });
  var paid = extras.reduce(function(t, x){ return t + x.amount; }, gross);
  var taken = lines.reduce(function(t, l){ return t + l.amount; }, 0);
  if (taken > paid + 0.004) return jsonResponse({ ok: false, error: "The deductions are more than the pay" });
  var id = String(p.id || newId("I")), date = String(p.dueDate);
  var incSh = getSheet(SHEET.INCOME), expSh = getSheet(SHEET.EXPENSES);
  ensureRowIds(SHEET.EXPENSES);
  var inc = [[date, gross, "Salary", s.name, s.account, "", "", id]];
  extras.forEach(function(x, k){ inc.push([date, x.amount, "Salary", s.name + (x.name ? " · " + x.name : ""), s.account, "", "", id + "-X" + (k + 1)]); });
  incSh.getRange(incSh.getLastRow() + 1, 1, inc.length, 8).setValues(inc);
  if (lines.length) {
    var now = Date.now();
    var exp = lines.map(function(l, k) {
      return [date, l.amount, l.type, l.name || l.type, s.account, "FALSE", "", "", "", "", id + "-D" + (k + 1), now, "deduction"];
    });
    ensureHeaders(expSh, 12, ["CreatedAt", "Kind"]);
    expSh.getRange(expSh.getLastRow() + 1, 1, exp.length, KIND_COL).setValues(exp);
  }
  var sh = getSheet(SHEET.SALARY);
  sh.getRange(s.rowIndex, 7).setNumberFormat("@");
  sh.getRange(s.rowIndex, 7).setValue(date);
  if (toBool(p.remember)) sh.getRange(s.rowIndex, 4, 1, 2).setValues([[gross, JSON.stringify(salaryLines(p.deductions))]]);
  return jsonResponse({ ok: true, id: id, net: round2(paid - taken) });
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
