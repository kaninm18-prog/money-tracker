// ── RECURRING EXPENSES ───────────────────────────────────────
// Each row is one independent recurring charge (own amount and day of month).
// checkRecurring() creates a normal Expenses row for every due month it has not created yet.
// AskAmount rows (column 12: the bill changes every month, e.g. electricity) are never created automatically:
// getRecurring lists their due dates still without an amount (`pending`), the app asks for the amount on a card,
// and fillRecurring adds that expense (or skipRecurring passes a month with no bill). Their Amount column keeps
// the last amount entered, only as a hint.

function recurringRow(d, ri) {
  return {
    rowIndex: ri, description: d[0], amount: toFloat(d[1]), category: d[2], account: d[3],
    dayOfMonth: parseInt(d[4]) || 1, startDate: formatDate(d[5]),
    status: d[6] || "active", lastGenerated: formatDate(d[7]), projectId: d[8] || "",
    frequency: String(d[9] || "monthly") === "yearly" ? "yearly" : "monthly",
    monthOfYear: parseInt(d[10]) || (formatDate(d[5]) ? parseInt(formatDate(d[5]).substring(5, 7)) : 1),
    askAmount: toBool(d[11])
  };
}
// The months to look at, from the one after LastGenerated (or the start month) up to today. Each: { due, counts }:
// `counts` = an entry belongs to that month (yearly: only in its month; never before the start date).
// `last` = the last due date passed (it becomes LastGenerated). Shared by the automatic rows and AskAmount rows.
function recurringDue(it, today) {
  var ty = parseInt(today.substring(0, 4)), tm = parseInt(today.substring(5, 7)), out = [], last = "", y, m;
  if (it.lastGenerated) {                       // continue after the last month already created
    y = parseInt(it.lastGenerated.substring(0, 4)); m = parseInt(it.lastGenerated.substring(5, 7)) + 1;
    if (m > 12) { m = 1; y++; }
  } else if (it.startDate) {                    // first run: begin in the start month
    y = parseInt(it.startDate.substring(0, 4)); m = parseInt(it.startDate.substring(5, 7));
  } else return { dates: out, last: last };
  for (var guard = 0; (y < ty || (y === ty && m <= tm)) && guard < 60; guard++) {
    var dim = new Date(y, m, 0).getDate();      // days in month (Feb 30 -> 28/29)
    var due = y + "-" + pad2(m) + "-" + pad2(Math.min(it.dayOfMonth, dim));
    if (due > today) break;                     // not due yet - try again next time
    out.push({ due: due, counts: (it.frequency !== "yearly" || m === it.monthOfYear) && (!it.startDate || due >= it.startDate) });
    last = due;
    m++; if (m > 12) { m = 1; y++; }
  }
  return { dates: out, last: last };
}
// AskAmount rows: the due dates that still need an amount, oldest first
function recurringPending(it, today) {
  if (it.status !== "active" || !it.askAmount) return [];
  return recurringDue(it, today).dates.filter(function(x){ return x.counts; }).map(function(x){ return x.due; });
}

function getRecurring() {
  var rows = sheetToRows(getSheet(SHEET.RECURRING), recurringRow), today = todayStr();
  rows.forEach(function(r){ r.pending = recurringPending(r, today); });
  return jsonResponse({ ok: true, recurring: rows });
}

function addRecurring(p) {
  var desc = String(p.description || "").trim();
  var amt  = toFloat(p.amount), ask = toBool(p.askAmount);
  if (!desc) return jsonResponse({ ok: false, error: "Description required" });
  if (!ask && amt <= 0) return jsonResponse({ ok: false, error: "Description and amount required" });
  var day = Math.min(31, Math.max(1, parseInt(p.dayOfMonth) || 1));
  var sh = getSheet(SHEET.RECURRING);
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 6).setNumberFormat("@"); sh.getRange(r, 8).setNumberFormat("@");
  var freq = p.frequency === "yearly" ? "yearly" : "monthly";
  var start = p.startDate || todayStr();
  var moy = Math.min(12, Math.max(1, parseInt(p.monthOfYear) || parseInt(start.substring(5, 7))));
  ensureHeaders(sh, 10, ["Frequency", "MonthOfYear", "AskAmount"]);
  sh.getRange(r, 1, 1, 12).setValues([[desc, amt > 0 ? amt : "", cleanName(p.category), p.account || "", day,
    start, p.status || "active", p.lastGenerated || "", p.projectId || "", freq, moy, ask ? "TRUE" : ""]]);
  return jsonResponse({ ok: true, rowIndex: r });
}

function updateRecurring(p) {
  var sh = getSheet(SHEET.RECURRING), row = resolveByKey(SHEET.RECURRING, p);
  if (!row) return staleResponse();
  var day = Math.min(31, Math.max(1, parseInt(p.dayOfMonth) || 1));
  var ask = p.askAmount === undefined ? toBool(sh.getRange(row, 12).getValue()) : toBool(p.askAmount);   // an older app keeps it
  if (!ask && toFloat(p.amount) <= 0) return jsonResponse({ ok: false, error: "Description and amount required" });
  sh.getRange(row, 6).setNumberFormat("@");
  sh.getRange(row, 1, 1, 7).setValues([[String(p.description || "").trim(), toFloat(p.amount) > 0 ? toFloat(p.amount) : "", cleanName(p.category),
    p.account || "", day, p.startDate || todayStr(), p.status || "active"]]);
  sh.getRange(row, 9).setValue(p.projectId || "");
  ensureHeaders(sh, 10, ["Frequency", "MonthOfYear", "AskAmount"]);
  var start = p.startDate || todayStr();
  sh.getRange(row, 10, 1, 3).setValues([[p.frequency === "yearly" ? "yearly" : "monthly",
    Math.min(12, Math.max(1, parseInt(p.monthOfYear) || parseInt(start.substring(5, 7)))), ask ? "TRUE" : ""]]);
  return jsonResponse({ ok: true });
}

function deleteRecurring(p) {
  var sh = getSheet(SHEET.RECURRING), row = resolveByKey(SHEET.RECURRING, p);
  if (!row) return staleResponse();
  sh.deleteRow(row);
  return jsonResponse({ ok: true });
}

function pad2(n) { return n < 10 ? "0" + n : "" + n; }

function checkRecurring() {
  var sh = getSheet(SHEET.RECURRING), expSh = getSheet(SHEET.EXPENSES);
  ensureRowIds(SHEET.EXPENSES);
  var today = todayStr();
  var items = sheetToRows(sh, recurringRow);
  var newRows = [], generated = 0;
  items.forEach(function(it) {
    if (it.status !== "active" || !it.amount || it.askAmount) return;    // AskAmount: the app asks (fillRecurring)
    var d = recurringDue(it, today);
    d.dates.forEach(function(x) {
      if (!x.counts) return;
      newRows.push([x.due, it.amount, it.category || "Subscription", it.description, it.account || "",
                    "TRUE", it.frequency, it.projectId || "", "", "", newId("E")]);
      generated++;
    });
    if (d.last) {
      sh.getRange(it.rowIndex, 8).setNumberFormat("@");
      sh.getRange(it.rowIndex, 8).setValue(d.last);
    }
  });
  if (newRows.length) expSh.getRange(expSh.getLastRow() + 1, 1, newRows.length, 11).setValues(newRows);
  return jsonResponse({ ok: true, generated: generated });
}

// An AskAmount bill: add this month's expense with the amount typed on the card. Only the oldest date still waiting
// can be filled, so LastGenerated moves forward one bill at a time. p: key (description), rowIndex, dueDate, amount,
// id (the app's client id: a resend after a lost answer finds it and adds nothing).
function fillRecurring(p) {
  if (p.id && idExists(SHEET.EXPENSES, p.id)) return jsonResponse({ ok: true, duplicate: true, id: p.id });
  var amt = round2(toFloat(p.amount));
  if (amt <= 0) return jsonResponse({ ok: false, error: "Enter the amount" });
  var it = askRow(p);
  if (!it) return staleResponse();
  if (it.error) return jsonResponse({ ok: false, error: it.error });
  var sh = getSheet(SHEET.RECURRING), expSh = getSheet(SHEET.EXPENSES);
  ensureRowIds(SHEET.EXPENSES);
  var id = p.id || newId("E");
  expSh.getRange(expSh.getLastRow() + 1, 1, 1, 11).setValues([[p.dueDate, amt, it.category || "Other", it.description,
    it.account || "", "TRUE", it.frequency, it.projectId || "", "", "", id]]);
  sh.getRange(it.rowIndex, 8).setNumberFormat("@");
  sh.getRange(it.rowIndex, 8).setValue(p.dueDate);
  sh.getRange(it.rowIndex, 2).setValue(amt);                         // the last amount: the hint next time
  return jsonResponse({ ok: true, id: id });
}
// An AskAmount bill with nothing to pay this time: pass the oldest date waiting without adding an expense.
function skipRecurring(p) {
  var it = askRow(p);
  if (!it) return staleResponse();
  if (it.error) return jsonResponse({ ok: false, error: it.error });
  var sh = getSheet(SHEET.RECURRING);
  sh.getRange(it.rowIndex, 8).setNumberFormat("@");
  sh.getRange(it.rowIndex, 8).setValue(p.dueDate);
  return jsonResponse({ ok: true });
}
// The AskAmount row for p (found by its description, like the other recurring edits), checked that p.dueDate is
// the oldest date still waiting. → the row, { error } or null (row gone).
function askRow(p) {
  var row = resolveByKey(SHEET.RECURRING, p);
  if (!row) return null;
  var it = recurringRow(getSheet(SHEET.RECURRING).getRange(row, 1, 1, 12).getValues()[0], row);
  if (!it.askAmount) return { error: "This recurring expense has a fixed amount" };
  var pending = recurringPending(it, todayStr());
  if (!pending.length || pending[0] !== String(p.dueDate || "")) return { error: "That bill was already entered, or isn't due yet. Pull to refresh." };
  return it;
}

function doGet() {
  return jsonResponse({ ok: true, message: "Money Tracker API v6 — live" });
}

