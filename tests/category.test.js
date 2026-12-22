// Category detail (getCategoryDetail, src/14_reports.gs): every expense of one category across months, the month
// totals, this month and the usual month. Project expenses are listed but kept out of the numbers, as on the
// dashboard. Read-only. Run with `npm test`.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBackend } = require('./harness');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.006, (msg || '') + ` expected ${b}, got ${a}`);
function setup() {
  const b = createBackend({ now: '2026-12-22T05:00:00Z' });
  b.api({ action: 'addAccount', name: 'Bank', type: 'bank', startingBalance: 100000 });
  b.api({ action: 'addProject', name: 'Japan trip', budget: 50000 });
  const exp = (date, amount, category, note, projectId) => b.api({ action: 'addExpense', date, amount, category, account: 'Bank', note: note || '', projectId: projectId || '' });
  return Object.assign(b, { exp, detail: name => b.api({ action: 'getCategoryDetail', name }) });
}

test('every expense of the category from every month, newest first; other categories left out', () => {
  const b = setup();
  b.exp('2026-10-05', 300, 'Food & Dining', 'Lunch');
  b.exp('2026-12-02', 120, 'Food & Dining', 'Coffee');
  b.exp('2026-12-20', 450, 'Food & Dining', 'Dinner');
  b.exp('2026-12-20', 999, 'Shopping', 'Shoes');
  const r = b.detail('Food & Dining');
  assert.ok(r.ok);
  assert.deepEqual(r.expenses.map(e => e.note), ['Dinner', 'Coffee', 'Lunch']);
  assert.ok(r.expenses.every(e => e.type === 'expense' && e.id && e.rowIndex), 'ids and rows, so the list can open each for editing');
  assert.equal(r.count, 3); near(r.total, 870);
  assert.deepEqual(r.months.map(m => [m.month, m.amount]), [['2026-12', 570], ['2026-10', 300]]);
});

test('this month and the usual month: the average counts quiet months, not months before the first use', () => {
  const b = setup();
  b.exp('2026-09-10', 600, 'Bills & Utilities');                 // first used in September
  b.exp('2026-11-10', 900, 'Bills & Utilities');                 // nothing in October
  b.exp('2026-12-10', 1000, 'Bills & Utilities');
  const r = b.detail('Bills & Utilities');
  near(r.thisMonth, 1000);
  assert.equal(r.averageMonths, 3, 'September, October, November');
  near(r.average, 500, '(600 + 0 + 900) / 3');
});

test('the average looks back at most 12 full months', () => {
  const b = setup();
  for (let m = 1; m <= 12; m++) b.exp('2025-' + String(m).padStart(2, '0') + '-15', 100, 'Transport');
  for (let m = 1; m <= 11; m++) b.exp('2026-' + String(m).padStart(2, '0') + '-15', 400, 'Transport');
  const r = b.detail('Transport');
  assert.equal(r.averageMonths, 12);
  near(r.average, (100 + 11 * 400) / 12, 'December 2025 to November 2026');
  near(r.thisMonth, 0);
});

test('project expenses are listed and marked, but kept out of the numbers (like the dashboard)', () => {
  const b = setup();
  b.exp('2026-12-05', 200, 'Food & Dining', 'Home');
  b.exp('2026-12-06', 5000, 'Food & Dining', 'Sushi in Osaka', 'Japan trip');
  const r = b.detail('Food & Dining');
  assert.equal(r.expenses.length, 2);
  assert.equal(r.expenses.find(e => e.note === 'Sushi in Osaka').projectId, 'Japan trip');
  near(r.total, 200); near(r.thisMonth, 200); assert.equal(r.count, 1);
  near(r.projectTotal, 5000); assert.equal(r.projectCount, 1);
});

test('the name matches without regard to capitals or extra spaces; empty and unknown categories are fine', () => {
  const b = setup();
  b.exp('2026-12-05', 80, 'Home and Decor', 'Bulbs');
  const r = b.detail('  home AND decor ');
  assert.equal(r.category, 'Home and Decor');
  assert.equal(r.expenses.length, 1);
  const none = b.detail('Never used');
  assert.ok(none.ok); assert.equal(none.expenses.length, 0); assert.equal(none.average, 0); assert.equal(none.averageMonths, 0);
  assert.equal(b.detail('').ok, false);
});

test('read-only: nothing in the sheet changes', () => {
  const b = setup();
  b.exp('2026-12-05', 80, 'Transport');
  b.api({ action: 'getCategoryDetail', name: 'Transport' });        // ids filled in once
  const snap = () => JSON.stringify(Object.keys(b.sheets).sort().map(n => [n, b.sheets[n].rows]));
  const before = snap();
  b.detail('Transport'); b.detail('Food & Dining');
  assert.equal(snap(), before);
});
