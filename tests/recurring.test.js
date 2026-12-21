// Recurring expenses (src/03_recurring.gs): the automatic ones (fixed amount) and the AskAmount ones (the amount
// changes each time, e.g. electricity): those are never added by themselves; the app asks on their due date and
// fillRecurring adds the expense (skipRecurring passes a month with no bill). Run with `npm test`.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBackend } = require('./harness');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.006, (msg || '') + ` expected ${b}, got ${a}`);
function setup(now) {
  const b = createBackend({ now: (now || '2026-12-28') + 'T05:00:00Z' });          // noon in Thailand
  b.api({ action: 'addAccount', name: 'UOB Privi', type: 'credit', startingBalance: 0, creditLimit: 100000 });
  b.api({ action: 'addAccount', name: 'Bank', type: 'bank', startingBalance: 50000 });
  const rec = () => b.api({ action: 'getRecurring' }).recurring;
  const one = name => rec().find(r => r.description === name);
  const expenses = () => b.sheets.Expenses ? b.sheets.Expenses.rows.slice(1) : [];
  const mea = extra => b.api(Object.assign({ action: 'addRecurring', description: 'Electricity', askAmount: true, dayOfMonth: 28,
    category: 'Home and Decor', account: 'UOB Privi', startDate: '2026-12-01' }, extra || {}));
  const fill = (dueDate, amount, extra) => b.api(Object.assign({ action: 'fillRecurring', key: 'Electricity', rowIndex: one('Electricity').rowIndex,
    dueDate, amount }, extra || {}));
  return Object.assign(b, { rec, one, expenses, mea, fill });
}

test('fixed amount (as before): one expense per due month since the start, LastGenerated, nothing twice', () => {
  const b = setup();
  assert.ok(b.api({ action: 'addRecurring', description: 'Netflix', amount: 419, dayOfMonth: 15, category: 'Entertainment',
    account: 'Bank', startDate: '2026-10-01' }).ok);
  assert.equal(b.api({ action: 'checkRecurring' }).generated, 3);
  const rows = b.expenses();
  assert.deepEqual(rows.map(r => [r[0], r[1], r[2], r[3], r[4], r[5], r[6]]), [
    ['2026-10-15', 419, 'Entertainment', 'Netflix', 'Bank', 'TRUE', 'monthly'],
    ['2026-11-15', 419, 'Entertainment', 'Netflix', 'Bank', 'TRUE', 'monthly'],
    ['2026-12-15', 419, 'Entertainment', 'Netflix', 'Bank', 'TRUE', 'monthly']]);
  assert.equal(b.one('Netflix').lastGenerated, '2026-12-15');
  assert.deepEqual(Array.from(b.one('Netflix').pending), [], 'fixed amounts never wait for an amount');
  assert.equal(b.api({ action: 'checkRecurring' }).generated, 0);
});

test('fixed amount, yearly: only in its month', () => {
  const b = setup();
  b.api({ action: 'addRecurring', description: 'Insurance', amount: 12000, dayOfMonth: 5, frequency: 'yearly', monthOfYear: 11,
    category: 'Bills & Utilities', account: 'Bank', startDate: '2025-01-01' });
  b.api({ action: 'checkRecurring' });
  assert.deepEqual(b.expenses().map(r => r[0]), ['2025-11-05', '2026-11-05']);
});

test('ask each time: no amount needed to set it up, never added by itself, waits on its due date', () => {
  const before = setup('2026-12-27');
  assert.ok(before.mea().ok, 'no amount needed');
  assert.equal(before.api({ action: 'checkRecurring' }).generated, 0);
  assert.deepEqual(Array.from(before.one('Electricity').pending), [], 'the 27th: not due yet');
  const b = setup('2026-12-28');
  b.mea();
  assert.equal(b.api({ action: 'checkRecurring' }).generated, 0, 'never created automatically');
  assert.equal(b.expenses().length, 0);
  const r = b.one('Electricity');
  assert.equal(r.askAmount, true); assert.equal(r.amount, 0);
  assert.deepEqual(Array.from(r.pending), ['2026-12-28'], 'due today: waiting for the amount');
  assert.deepEqual(Array.from(b.api({ action: 'bootstrap', month: 12, year: 2026 }).recurringExpenses.recurring[0].pending), ['2026-12-28'], 'in the startup data too');
  assert.equal(b.sheets.RecurringExpenses.rows[0][11], 'AskAmount', 'the column at the end');
});

test('entering the amount adds the expense on the due date, moves on, remembers the amount; the balance follows', () => {
  const b = setup();
  b.mea();
  const res = b.fill('2026-12-28', 1234.56, { id: 'Eclient0001' });
  assert.ok(res.ok, res.error);
  const rows = b.expenses();
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0][0], rows[0][1], rows[0][2], rows[0][3], rows[0][4], rows[0][5], rows[0][6], rows[0][10]],
    ['2026-12-28', 1234.56, 'Home and Decor', 'Electricity', 'UOB Privi', 'TRUE', 'monthly', 'Eclient0001']);
  const r = b.one('Electricity');
  assert.deepEqual(Array.from(r.pending), []);
  assert.equal(r.lastGenerated, '2026-12-28');
  near(r.amount, 1234.56, 'kept as the hint for next time');
  near(b.api({ action: 'getAccounts' }).accounts.find(a => a.name === 'UOB Privi').balance, -1234.56, 'charged to the card');
  assert.equal(b.api({ action: 'checkRecurring' }).generated, 0, 'still never added by itself');
  const again = b.fill('2026-12-28', 1234.56, { id: 'Eclient0001' });
  assert.ok(again.ok && again.duplicate, 'a resend after a lost answer adds nothing');
  assert.equal(b.expenses().length, 1);
});

test('several months waiting: oldest first; skipping a month adds nothing', () => {
  const b = setup();
  b.mea({ startDate: '2026-10-01' });
  assert.deepEqual(Array.from(b.one('Electricity').pending), ['2026-10-28', '2026-11-28', '2026-12-28']);
  assert.equal(b.fill('2026-11-28', 900).ok, false, 'not the oldest');
  assert.ok(b.fill('2026-10-28', 800).ok);
  assert.ok(b.api({ action: 'skipRecurring', key: 'Electricity', rowIndex: b.one('Electricity').rowIndex, dueDate: '2026-11-28' }).ok);
  assert.deepEqual(Array.from(b.one('Electricity').pending), ['2026-12-28']);
  assert.ok(b.fill('2026-12-28', 950).ok);
  assert.deepEqual(b.expenses().map(r => [r[0], r[1]]), [['2026-10-28', 800], ['2026-12-28', 950]]);
  assert.equal(b.fill('2026-12-28', 950).ok, false, 'already entered');
});

test('refused: no amount, a fixed-amount row, a deleted row, a paused row waits for nothing', () => {
  const b = setup();
  b.mea();
  assert.equal(b.fill('2026-12-28', 0).ok, false);
  b.api({ action: 'addRecurring', description: 'Netflix', amount: 419, dayOfMonth: 1, category: 'Entertainment', account: 'Bank', startDate: '2026-12-01' });
  const fixed = b.api({ action: 'fillRecurring', key: 'Netflix', rowIndex: b.one('Netflix').rowIndex, dueDate: '2026-12-01', amount: 1 });
  assert.equal(fixed.ok, false); assert.match(fixed.error, /fixed amount/);
  const r = b.one('Electricity');
  b.api({ action: 'updateRecurring', key: 'Electricity', rowIndex: r.rowIndex, description: 'Electricity', askAmount: true, dayOfMonth: 28,
    category: 'Home and Decor', account: 'UOB Privi', startDate: '2026-12-01', status: 'paused' });
  assert.deepEqual(Array.from(b.one('Electricity').pending), [], 'paused');
  b.api({ action: 'deleteRecurring', key: 'Electricity', rowIndex: r.rowIndex });
  assert.equal(b.api({ action: 'fillRecurring', key: 'Electricity', rowIndex: r.rowIndex, dueDate: '2026-12-28', amount: 5 }).stale, true);
});

test('editing: an older app (no askAmount sent) keeps the setting; a fixed one still needs its amount', () => {
  const b = setup();
  b.mea();
  const r = b.one('Electricity');
  assert.ok(b.api({ action: 'updateRecurring', key: 'Electricity', rowIndex: r.rowIndex, description: 'Electricity', amount: 0, dayOfMonth: 27,
    category: 'Home and Decor', account: 'UOB Privi', startDate: '2026-12-01', status: 'active' }).ok);
  assert.equal(b.one('Electricity').askAmount, true);
  assert.equal(b.one('Electricity').dayOfMonth, 27);
  assert.equal(b.api({ action: 'updateRecurring', key: 'Electricity', rowIndex: r.rowIndex, description: 'Electricity', askAmount: false, amount: 0,
    dayOfMonth: 27, category: 'Home and Decor', account: 'UOB Privi', startDate: '2026-12-01' }).ok, false, 'turning it off needs an amount');
  assert.equal(b.api({ action: 'addRecurring', description: 'Gym', dayOfMonth: 1, category: 'Health', account: 'Bank' }).ok, false);
});

test('ask each time, yearly: only in its month', () => {
  const b = setup();
  b.mea({ frequency: 'yearly', monthOfYear: 11, startDate: '2025-01-01', dayOfMonth: 5 });
  assert.deepEqual(Array.from(b.one('Electricity').pending), ['2025-11-05', '2026-11-05']);
});
