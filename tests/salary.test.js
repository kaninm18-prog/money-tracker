// Salary (src/26_salary.gs): set up once with the gross pay and the deductions; on each pay day the app shows a card,
// and addSalary adds one Income row (gross) and one Expenses row per deduction (Kind = "deduction"), so the account
// moves by the net pay. Deductions are not spending: totals, budgets, trends, category detail and suggestions leave
// them out, and the year review shows them on their own. Run with `npm test`.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBackend } = require('./harness');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.006, (msg || '') + ` expected ${b}, got ${a}`);
const PLAN = { action: 'setSalary', name: 'Salary', account: 'Bank', dayOfMonth: 25, gross: 50000, startDate: '2026-10-01',
  deductions: [{ type: 'Social Security', amount: 750 }, { type: 'Tax', amount: 2000 }, { type: 'Provident fund', amount: 2500 },
    { name: 'Co-op', type: 'Other deduction', amount: 1000 }] };
function setup(now) {
  const b = createBackend({ now: (now || '2026-12-26') + 'T05:00:00Z' });
  b.api({ action: 'addAccount', name: 'Bank', type: 'bank', startingBalance: 10000 });
  b.api({ action: 'addAccount', name: 'USD', type: 'bank', startingBalance: 0, currency: 'USD', rate: 35 });
  const sal = () => b.api({ action: 'getSalary' }).salary;
  const one = () => sal()[0];
  const bank = () => b.api({ action: 'getAccounts' }).accounts.find(a => a.name === 'Bank').balance;
  const add = (dueDate, extra) => b.api(Object.assign({ action: 'addSalary', key: 'Salary', rowIndex: one().rowIndex, dueDate,
    gross: one().gross, deductions: one().deductions }, extra || {}));
  return Object.assign(b, { sal, one, bank, add });
}

test('set up: saved with its deductions, pay days waiting since the start, checks', () => {
  const b = setup();
  assert.ok(b.api(PLAN).ok);
  const s = b.one();
  assert.equal(s.gross, 50000);
  assert.equal(s.account, 'Bank');
  assert.deepEqual(s.deductions.map(l => [l.name, l.type, l.amount]),
    [['', 'Social Security', 750], ['', 'Tax', 2000], ['', 'Provident fund', 2500], ['Co-op', 'Other deduction', 1000]]);
  assert.deepEqual(Array.from(s.pending), ['2026-10-25', '2026-11-25', '2026-12-25']);
  assert.equal(b.api(PLAN).error, 'There is already a salary with that name');
  assert.match(b.api(Object.assign({}, PLAN, { name: 'X', account: 'USD' })).error, /baht/);
  assert.match(b.api(Object.assign({}, PLAN, { name: 'X', gross: 0 })).error, /gross/);
  assert.match(b.api(Object.assign({}, PLAN, { name: 'X', gross: 1000 })).error, /more than the salary/);
  assert.equal(b.api({ action: 'checkRecurring' }).generated, 0, 'never added by itself');
  assert.equal(b.bank(), 10000);
  // the bootstrap carries it
  assert.equal(b.api({ action: 'bootstrap', month: 12, year: 2026 }).salary.salary.length, 1);
});

test('add: gross as Income, each deduction as a marked expense, the account moves by the net, nothing twice', () => {
  const b = setup();
  b.api(PLAN);
  const res = b.add('2026-10-25', { id: 'Iabc' });
  assert.ok(res.ok);
  near(res.net, 43750);
  near(b.bank(), 10000 + 43750, 'net pay into the account');
  const inc = b.sheets.Income.rows.slice(1);
  assert.deepEqual(inc.map(r => [r[0], r[1], r[2], r[3], r[4], r[7]]), [['2026-10-25', 50000, 'Salary', 'Salary', 'Bank', 'Iabc']]);
  const exp = b.sheets.Expenses.rows.slice(1);
  assert.deepEqual(exp.map(r => [r[0], r[1], r[2], r[3], r[4], r[10], r[12]]), [
    ['2026-10-25', 750, 'Social Security', 'Social Security', 'Bank', 'Iabc-D1', 'deduction'],
    ['2026-10-25', 2000, 'Tax', 'Tax', 'Bank', 'Iabc-D2', 'deduction'],
    ['2026-10-25', 2500, 'Provident fund', 'Provident fund', 'Bank', 'Iabc-D3', 'deduction'],
    ['2026-10-25', 1000, 'Other deduction', 'Co-op', 'Bank', 'Iabc-D4', 'deduction']]);
  assert.equal(b.sheets.Expenses.rows[0][12], 'Kind', 'header added');
  assert.equal(b.one().lastAdded, '2026-10-25');
  assert.deepEqual(Array.from(b.one().pending), ['2026-11-25', '2026-12-25']);
  // a resend after a lost answer adds nothing
  assert.ok(b.api({ action: 'addSalary', key: 'Salary', rowIndex: b.one().rowIndex, dueDate: '2026-10-25', gross: 50000, id: 'Iabc' }).duplicate);
  assert.equal(b.sheets.Income.rows.length, 2);
  // only the oldest pay day waiting can be added
  assert.match(b.add('2026-12-25').error, /already added|isn't due/);
  assert.match(b.add('2026-10-25').error, /already added|isn't due/);
});

test('add with changed numbers: a one-off extra line, an extra deduction, zero lines skipped; remember keeps them', () => {
  const b = setup();
  b.api(PLAN);
  const lines = b.one().deductions.map(l => Object.assign({}, l));
  lines[1].amount = 2300;                                   // tax changed this month
  lines[3].amount = 0;                                      // no co-op this month
  lines.push({ name: 'Loan', type: 'Other deduction', amount: 500 });
  const res = b.add('2026-10-25', { gross: 52000, deductions: lines, extras: [{ name: 'Overtime', amount: 3000 }, { name: 'none', amount: 0 }], id: 'Ix' });
  near(res.net, 52000 + 3000 - 750 - 2300 - 2500 - 500);
  near(b.bank(), 10000 + res.net);
  assert.deepEqual(b.sheets.Income.rows.slice(1).map(r => [r[1], r[3], r[7]]), [[52000, 'Salary', 'Ix'], [3000, 'Salary · Overtime', 'Ix-X1']]);
  assert.deepEqual(b.sheets.Expenses.rows.slice(1).map(r => [r[1], r[3]]), [[750, 'Social Security'], [2300, 'Tax'], [2500, 'Provident fund'], [500, 'Loan']]);
  assert.equal(b.one().gross, 50000, 'not remembered unless asked');
  // remember: the next card starts from these amounts (the one-off extra is never remembered)
  b.add('2026-11-25', { gross: 52000, deductions: lines, remember: true, id: 'Iy' });
  assert.equal(b.one().gross, 52000);
  assert.deepEqual(b.one().deductions.map(l => l.amount), [750, 2300, 2500, 0, 500]);
  assert.match(b.add('2026-12-25', { gross: 1000 }).error, /more than the pay/);
});

test('skip a pay day, pause, change and delete; the rows already added stay', () => {
  const b = setup();
  b.api(PLAN);
  assert.ok(b.api({ action: 'skipSalary', key: 'Salary', rowIndex: b.one().rowIndex, dueDate: '2026-10-25' }).ok);
  assert.deepEqual(Array.from(b.one().pending), ['2026-11-25', '2026-12-25']);
  assert.equal(b.sheets.Income ? b.sheets.Income.rows.length : 1, 1, 'nothing added');
  b.add('2026-11-25');
  assert.ok(b.api(Object.assign({}, PLAN, { key: 'Salary', rowIndex: b.one().rowIndex, gross: 60000, dayOfMonth: 28, status: 'paused' })).ok);
  assert.equal(b.one().gross, 60000);
  assert.equal(b.one().lastAdded, '2026-11-25', 'kept');
  assert.deepEqual(Array.from(b.one().pending), [], 'paused');
  assert.ok(b.api({ action: 'deleteSalary', key: 'Salary', rowIndex: b.one().rowIndex }).ok);
  assert.equal(b.sal().length, 0);
  assert.equal(b.sheets.Income.rows.length, 2, 'the added salary stays');
});

test('deductions are not spending: summary, year review, trends, budgets, category detail, suggestions', () => {
  const b = setup('2026-12-26');
  b.api(PLAN);
  b.add('2026-10-25'); b.add('2026-11-25'); b.add('2026-12-25');
  b.api({ action: 'addExpense', date: '2026-12-10', amount: 3000, category: 'Food & Dining', account: 'Bank' });
  b.api({ action: 'addExpense', date: '2026-12-11', amount: 100, category: 'Tax', account: 'Bank', note: 'land tax' });   // a real expense named Tax
  // the transaction list marks them
  const txns = b.api({ action: 'getAllTransactions', month: 12, year: 2026 }).transactions;
  assert.equal(txns.filter(t => t.type === 'deduction').length, 4);
  assert.equal(txns.filter(t => t.type === 'expense').length, 2);
  // summary
  const sum = b.api({ action: 'getSummary', month: 12, year: 2026 });
  near(sum.totalExpense, 3100); near(sum.totalDeductions, 6250); near(sum.totalIncome, 50000); near(sum.net, 50000 - 6250 - 3100);
  // year review: income is gross, deductions on their own, the surplus after both, the rate of take-home pay
  const yr = b.api({ action: 'getAnnualSummary', year: 2026 });
  near(yr.totalIncome, 150000); near(yr.totalDeductions, 18750); near(yr.totalExpenses, 3100);
  near(yr.surplus, 150000 - 18750 - 3100);
  assert.equal(yr.savingsRate, Math.round((150000 - 18750 - 3100) / (150000 - 18750) * 100));
  assert.deepEqual(yr.deductions.map(d => [d.category, d.amount]),
    [['Provident fund', 7500], ['Tax', 6000], ['Other deduction', 3000], ['Social Security', 2250]]);
  assert.ok(!yr.categories.some(c => c.category === 'Social Security'), 'not in the spending categories');
  near(yr.categories.find(c => c.category === 'Tax').amount, 100, 'only the real Tax expense');
  near(yr.monthly[11].deductions, 6250); near(yr.monthly[11].net, 50000 - 6250 - 3100);
  // trends
  const dec = b.api({ action: 'getTrends' }).months.slice(-1)[0];
  near(dec.expense, 3100); near(dec.deductions, 6250); assert.equal(dec.byCat['Social Security'], undefined);
  // budgets and category detail
  b.api({ action: 'setBudget', category: 'Tax', monthlyLimit: 1000 });
  near(b.api({ action: 'getBudgets', month: 12, year: 2026 }).budgets[0].spent, 100);
  const cd = b.api({ action: 'getCategoryDetail', name: 'Tax' });
  assert.equal(cd.expenses.length, 1); near(cd.thisMonth, 100);
  // suggestions never learn them
  const hist = b.api({ action: 'bootstrap', month: 12, year: 2026 }).history.rows;
  assert.equal(hist.filter(r => r[2] === 'Social Security').length, 0);
  // an edit (the app's deduction form uses updateExpense) keeps it a deduction
  const d1 = txns.find(t => t.type === 'deduction' && t.category === 'Tax');
  assert.ok(b.api({ action: 'updateExpense', rowIndex: d1.rowIndex, id: d1.id, date: d1.date, amount: 2100, category: 'Tax', note: 'Tax', account: 'Bank' }).ok);
  const again = b.api({ action: 'getAllTransactions', month: 12, year: 2026 }).transactions.find(t => t.id === d1.id);
  assert.equal(again.type, 'deduction'); assert.equal(again.amount, 2100);
});

test('extra income, a company-paid benefit (income and taken off again) and amounts left blank until pay day', () => {
  const b = setup();
  const lines = [{ type: 'Tax', amount: 2000 }, { name: 'Phone allowance', type: 'Extra income', amount: 500 },
    { name: 'Housing loan interest', type: 'Company-paid benefit', amount: '', ask: true }];
  assert.ok(b.api(Object.assign({}, PLAN, { deductions: lines })).ok);
  assert.deepEqual(b.one().deductions.map(l => [l.type, l.amount, !!l.ask]),
    [['Tax', 2000, false], ['Extra income', 500, false], ['Company-paid benefit', 0, true]]);
  // the blank one has to be filled in; nothing is added until then
  assert.match(b.add('2026-10-25', { deductions: lines }).error, /Enter the amount for Housing loan interest/);
  assert.equal(b.bank(), 10000);
  const filled = [lines[0], lines[1], Object.assign({}, lines[2], { amount: 8123.45 })];
  const res = b.add('2026-10-25', { deductions: filled, id: 'Ib', remember: true });
  near(res.net, 48500, 'the benefit does not reach the bank');
  near(b.bank(), 58500);
  assert.deepEqual(b.sheets.Income.rows.slice(1).map(r => [r[1], r[3]]),
    [[50000, 'Salary'], [500, 'Salary · Phone allowance'], [8123.45, 'Salary · Housing loan interest']]);
  assert.deepEqual(b.sheets.Expenses.rows.slice(1).map(r => [r[1], r[2], r[3], r[12]]),
    [[2000, 'Tax', 'Tax', 'deduction'], [8123.45, 'Company-paid benefit', 'Housing loan interest', 'deduction']]);
  assert.deepEqual(b.one().deductions.map(l => [l.amount, !!l.ask]), [[2000, false], [500, false], [0, true]], 'remember: still asked next time');
  const yr = b.api({ action: 'getAnnualSummary', year: 2026 });
  near(yr.totalIncome, 58623.45); near(yr.surplus, 48500); assert.equal(yr.totalExpenses, 0);
  // a one-off benefit on the card, and 0 for a month without one
  const r2 = b.add('2026-11-25', { deductions: [lines[0], lines[1], Object.assign({}, lines[2], { amount: 0 })],
    extras: [{ name: 'Course', type: 'Company-paid benefit', amount: 900 }] });
  near(r2.net, 48500); near(b.bank(), 107000);
});

// ── a loan paid through the payroll (exported for the Wealth Planner's loan card) ──
test('a salary line can name a loan: its deduction row is marked, the export lists it, the money is unchanged', () => {
  const b = setup();
  b.api(Object.assign({}, PLAN, { deductions: PLAN.deductions.concat([
    { name: 'Housing loan', type: 'Other deduction', amount: 20000, loan: 'KBank mortgage' },
    { name: 'Loan interest', type: 'Company-paid benefit', amount: 8875.5, loan: 'KBank mortgage' },
    { name: 'Tax', type: 'Tax', amount: 0, loan: 'ignored on a tax line' }]) }));
  const lines = b.one().deductions;
  assert.equal(lines.find(l => l.name === 'Housing loan').loan, 'KBank mortgage');
  assert.equal(lines.find(l => l.name === 'Loan interest').loan, 'KBank mortgage');
  assert.equal(lines.find(l => l.type === 'Tax' && l.name === 'Tax').loan, undefined, 'only a deduction or a benefit can pay a loan');
  const before = b.bank();
  // the card sends the lines without the loan names (as js/salary.js does): the saved ones are kept
  const cardLines = b.one().deductions.map(l => ({ name: l.name, type: l.type, amount: l.amount }));
  assert.ok(b.add('2026-10-25', { deductions: cardLines, id: 'Isal1', remember: true }).ok);
  near(b.bank(), before + 50000 - 750 - 2000 - 2500 - 1000 - 20000, 'the benefit adds and takes off the same');
  const rows = b.sheets.Expenses.rows;
  assert.deepEqual(Array.from(rows[0]).slice(12, 15), ['Kind', 'Loan', 'LoanPart']);
  const marked = rows.slice(1).filter(r => r[13]).map(r => [r[3], r[13], r[14], r[1]]);
  assert.deepEqual(JSON.parse(JSON.stringify(marked)), [['Housing loan', 'KBank mortgage', 'payment', 20000], ['Loan interest', 'KBank mortgage', 'interest', 8875.5]]);
  assert.equal(b.one().deductions.find(l => l.name === 'Housing loan').loan, 'KBank mortgage', 'remember keeps the loan names');
  const ex = JSON.parse(JSON.stringify(b.sheets._Export_LoanPayments.rows));
  assert.deepEqual(ex[0], ['Id', 'Date', 'Loan', 'Part', 'Amount']);
  assert.deepEqual(ex.slice(1).map(r => r.slice(1)), [['2026-10-25', 'KBank mortgage', 'payment', 20000], ['2026-10-25', 'KBank mortgage', 'interest', 8875.5]]);
  // rebuilt on every load: a deleted row leaves the export
  const hid = ex[1][0];
  b.api({ action: 'deleteExpense', id: hid, rowIndex: rows.findIndex(r => r[10] === hid) + 1 });
  b.api({ action: 'bootstrap' });
  assert.equal(b.sheets._Export_LoanPayments.rows.length, 2, 'only the interest row is left');
});

test('no line names a loan: no export tab is made', () => {
  const b = setup();
  b.api(PLAN); b.add('2026-10-25');
  b.api({ action: 'bootstrap' });
  assert.equal(b.sheets._Export_LoanPayments, undefined);
});
