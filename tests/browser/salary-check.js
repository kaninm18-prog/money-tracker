#!/usr/bin/env node
// Browser check of the salary (src/26_salary.gs, js/salary.js): set it up in Settings, the dashboard's "Salary to add"
// card on pay day (numbers filled in, net worked out as you type, a one-off line, remember), Add (income + deductions),
// deductions not counted as spending, editing one, the year review, No salary this month, an old backend, lock clears it.
// The real app in Chromium; Apps Script answered by the real backend on the fake sheet through page.route, so nothing
// leaves this machine. Run: node tests/browser/salary-check.js (SHOTS=dir saves shots)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createBackend, TOKEN } = require('../harness');

const ROOT = path.join(__dirname, '..', '..');
const FAKE_URL = 'https://script.google.com/macros/s/FAKE-FOR-TESTS/exec';   // never reached: page.route answers
const PIN = '123456';
const SHOTS = process.env.SHOTS || '';
const PIN2 = '654321';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    }).listen(0, '127.0.0.1', () => res(srv));
  });
}

const SECRET = 'UOB Privi';
function makeBackend() {
  const b = createBackend();                       // real clock: the app and the backend agree on "today"
  b.api({ action: 'addAccount', name: SECRET, type: 'credit', startingBalance: 0, creditLimit: 100000 });
  b.api({ action: 'addAccount', name: 'Bank', type: 'bank', startingBalance: 50000 });
  return b;
}
let backend = makeBackend();
let oldBackend = false;
const calls = [];
const ym = (k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

async function newPage(browser, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }, opts || {}));
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/script.google.com/**', async r => {
    let body = {};
    try { body = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    calls.push(body);
    let out;
    if (oldBackend && /Salary$/.test(body.action) && /^(add|skip)/.test(body.action)) out = { ok: false, error: 'Unknown action: ' + body.action };
    else { try { out = backend.api(Object.assign({}, body)); } catch (e) { out = { ok: false, error: String(e) }; } }
    if (body.token !== TOKEN) out = { ok: false, auth: true, error: 'unauthorized' };
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(out) }).catch(() => {});
  });
  return { ctx, page, errors };
}
async function typePin(page, pin) { await page.keyboard.type(pin, { delay: 20 }); }
async function waitUnlocked(page) {
  await page.waitForFunction(() => document.getElementById('app').style.display === 'flex' && accounts.length > 0, null, { timeout: 15000 });
}
async function setupAndUnlock(page, base) {
  await page.goto(base);
  await page.fill('#script-url-input', FAKE_URL); await page.fill('#script-token-input', TOKEN);
  await page.click('text=Next: set a PIN');
  await typePin(page, PIN); await page.waitForTimeout(150); await typePin(page, PIN);
  await waitUnlocked(page);
}
async function shot(page, name) { if (SHOTS) await page.waitForTimeout(500), await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
function step(name) { console.log('✓ ' + name); }

(async () => {
  const srv = await serve();
  const BASE = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const money = s => Number(String(s).replace(/[^0-9.\-−]/g, '').replace('−', '-'));

  {
    const { ctx, page, errors } = await newPage(browser);
    await setupAndUnlock(page, BASE);
    // Settings → Salary → set up, paid on the 1st (so it is due this month)
    await page.evaluate(() => { openSettings(); });
    assert.match(await page.textContent('#settings-salary'), /Not set up yet/);
    await page.click('#sal-new-btn');
    assert.equal(await page.inputValue('#sal-set-name'), 'Salary');
    assert.equal(await page.inputValue('#sal-set-acct'), 'Bank', 'the bank account is chosen; credit cards are not offered');
    assert.ok(!(await page.$$eval('#sal-set-acct option', o => o.map(x => x.value))).includes(SECRET));
    await page.fill('#sal-set-day', '1');
    await page.fill('#sal-set-gross', '50000');
    const rows = page.locator('#sal-set-lines .sal-setline');
    assert.equal(await rows.count(), 3);
    await rows.nth(0).locator('input[type=number]').fill('750');
    await rows.nth(1).locator('input[type=number]').fill('2000');
    await rows.nth(2).locator('input[type=number]').fill('2500');
    await page.click('text=+ Add deduction');
    await rows.nth(3).locator('.sal-xname').fill('Co-op');
    await rows.nth(3).locator('input[type=number]').fill('1000');
    assert.match(await page.textContent('#sal-set-net'), /43,750/);
    await page.fill('#sal-set-start', ym(0) + '-01');
    await shot(page, 'salary-setup');
    await page.click('#sal-set-save');
    await page.waitForFunction(() => !document.querySelector('#salary-modal.open'));
    const set = calls.filter(c => c.action === 'setSalary').pop();
    assert.deepEqual(set.deductions, [{ name: '', type: 'Social Security', amount: 750 }, { name: '', type: 'Tax', amount: 2000 },
      { name: '', type: 'Provident fund', amount: 2500 }, { name: 'Co-op', type: 'Other deduction', amount: 1000 }]);
    await page.waitForFunction(() => document.getElementById('salary-card').style.display !== 'none', null, { timeout: 10000 });
    assert.match(await page.textContent('#settings-salary'), /Salary.*Day 1 · Bank.*50,000.*net.*43,750/);
    await page.evaluate(() => closeModal('settings-modal'));
    step('Settings: set up with gross, preset deductions and an own line; the net shows; the card appears on pay day');

    // The card: every number filled in; change tax, add a one-off overtime line; the net follows as you type
    assert.match(await page.textContent('#salary-list'), /Salary.*Pay day 1 .* · Bank.*Gross salary.*Social Security.*Tax.*Provident fund.*Co-op/);
    assert.equal(money(await page.textContent('[id^=sal-net-]')), 43750);
    await page.fill('[id$="-1"][id^=sal-d-]', '2300');
    assert.equal(money(await page.textContent('[id^=sal-net-]')), 43450);
    await page.click('.sal-addline');
    await page.fill('[id^=sal-xn-]', 'Overtime');
    await page.fill('[id^=sal-xa-]', '3000');
    assert.equal(money(await page.textContent('[id^=sal-net-]')), 46450);
    await page.check('[id^=sal-rem-]');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no sideways scroll (' + sw + ')');
    await page.locator('#salary-card').scrollIntoViewIfNeeded();
    await shot(page, 'salary-card');
    step('card: numbers filled in, change one, add a one-off line, the net to the bank follows; fits 390 px');

    // Add → income (gross + overtime) and one deduction each; dashboard: Expense 0, Net after deductions
    await page.click('.sal-add');
    await page.waitForFunction(() => /Salary added · .*46,450 to Bank/.test(document.getElementById('toast').textContent));
    await page.waitForFunction(() => document.getElementById('salary-card').style.display === 'none');
    const inc = backend.sheets.Income.rows.slice(1), ded = backend.sheets.Expenses.rows.slice(1);
    assert.deepEqual(inc.map(r => [r[0], r[1], r[2], r[3], r[4]]), [[ym(0) + '-01', 50000, 'Salary', 'Salary', 'Bank'], [ym(0) + '-01', 3000, 'Salary', 'Salary · Overtime', 'Bank']]);
    assert.deepEqual(ded.map(r => [r[1], r[2], r[12]]), [[750, 'Social Security', 'deduction'], [2300, 'Tax', 'deduction'], [2500, 'Provident fund', 'deduction'], [1000, 'Other deduction', 'deduction']]);
    const plan = backend.api({ action: 'getSalary' }).salary[0];
    assert.equal(plan.deductions[1].amount, 2300, 'remembered');
    assert.equal(money(await page.textContent('#stat-income')), 53000);
    assert.equal(money(await page.textContent('#stat-expense')), 0, 'deductions are not spending');
    assert.equal(money(await page.textContent('#stat-net')), 46450);
    assert.match(await page.textContent('#stat-ded'), /before .*6,550 in salary deductions/);
    assert.match(await page.textContent('#cat-breakdown'), /No expenses this month/);
    step('Add: gross and overtime as income, each deduction on its own; Expense stays 0, Net is after the deductions');

    // Transactions: marked as salary deductions; tap one → its own form; the change keeps it a deduction
    await page.evaluate(() => showPage('transactions'));
    assert.match(await page.textContent('#transactions-list'), /Tax.*salary deduction.*Bank/);
    await page.locator('#transactions-list .txn-item', { hasText: 'Co-op' }).click();
    await page.waitForSelector('#deduction-modal.open');
    assert.equal(await page.inputValue('#ded-type'), 'Other deduction');
    await page.fill('#ded-amount', '1200');
    await page.click('#deduction-modal >> text=Update');
    await page.waitForFunction(() => /Updated/.test(document.getElementById('toast').textContent));
    await page.waitForFunction(() => transactions.some(t => t.type === 'deduction' && t.amount === 1200));
    const upd = calls.filter(c => c.action === 'updateExpense').pop();
    assert.equal(upd.category, 'Other deduction'); assert.equal(upd.note, 'Co-op');
    await page.evaluate(() => { setTypeTab('expense'); });
    assert.match(await page.textContent('#transactions-list'), /No transactions found/, 'not under Expenses');
    await page.evaluate(() => { setTypeTab('all'); showPage('dashboard'); });
    step('Transactions: marked "salary deduction", its own form, still a deduction after a change, not under Expenses');

    // Year review: deductions on their own; savings rate of take-home pay
    await page.evaluate(() => showAnnualSummary());
    await page.waitForFunction(() => /Salary deductions/.test(document.getElementById('annual-summary-content').textContent), null, { timeout: 10000 });
    const yr = await page.textContent('#annual-summary-content');
    assert.match(yr, /Salary deductions.*Provident fund.*Tax.*Other deduction.*Social Security/);
    assert.match(yr, /6,750 taken off your pay/);
    assert.match(yr, /100%Savings Rate/, 'nothing spent: all take-home pay saved');
    await shot(page, 'salary-year');
    await page.evaluate(() => closeAnnualSummary());
    step('year review: a Salary deductions card by type; the savings rate is of take-home pay');

    // Several months waiting; an old backend; No salary this month
    backend.api({ action: 'setSalary', name: 'Side job', account: 'Bank', dayOfMonth: 1, gross: 8000, startDate: ym(-1) + '-01', deductions: [{ type: 'Tax', amount: 240 }] });
    await page.evaluate(() => loadAll());
    await page.waitForFunction(() => /Side job.*1 more month waiting/.test(document.getElementById('salary-list').textContent), null, { timeout: 10000 });
    oldBackend = true;
    await page.click('.sal-add');
    await page.waitForFunction(() => /Update the backend first/.test(document.getElementById('toast').textContent));
    oldBackend = false;
    page.once('dialog', d => d.accept());
    await page.click('.sal-skip');
    await page.waitForFunction(() => /Skipped Side job/.test(document.getElementById('toast').textContent));
    await page.waitForFunction(() => /Side job/.test(document.getElementById('salary-list').textContent) && !/more month/.test(document.getElementById('salary-list').textContent));
    assert.equal(backend.sheets.Income.rows.length - 1, 2, 'skipping adds nothing');
    step('oldest pay day first, "N more months waiting"; an old backend is told to update; No salary this month adds nothing');

    // An amount left blank in Settings (company-paid benefit) and an extra income line: the card asks for it
    await page.evaluate(() => { openSettings(); openSalarySetup(salaryPlans.filter(s => s.name === 'Side job')[0].rowIndex); });
    await page.click('text=+ Add extra income');
    const last = page.locator('#sal-set-lines .sal-setline').last();
    await last.locator('.sal-xkind').selectOption('Company-paid benefit');
    await last.locator('.sal-xname').fill('Housing loan interest');
    // it can name a Wealth Planner loan (shown only for a deduction or a benefit)
    assert.equal(await last.locator('.sal-xloan').isVisible(), true);
    assert.equal(await page.locator('#sal-set-lines .sal-setline').first().locator('.sal-xloan').isVisible(), false, 'not on a tax / social security line');
    await last.locator('.sal-xloan').fill('KBank mortgage');
    assert.match(await page.textContent('#sal-set-net'), /7,760, before 1 to fill in/);
    await shot(page, 'salary-setup-blank');
    await page.click('#sal-set-save');
    await page.waitForFunction(() => !document.querySelector('#salary-modal.open'));
    await page.waitForFunction(() => /Housing loan interest/.test(document.getElementById('salary-list').textContent));
    assert.equal(calls.filter(c => c.action === 'setSalary').pop().deductions.find(l => l.name === 'Housing loan interest').loan, 'KBank mortgage');
    assert.match(await page.textContent('#settings-salary'), /1 to fill in on pay day/);
    await page.evaluate(() => closeModal('settings-modal'));
    const before = calls.filter(c => c.action === 'addSalary').length;
    await page.click('.sal-add');
    assert.match(await page.textContent('#toast'), /Enter the amount for Housing loan interest/);
    assert.equal(calls.filter(c => c.action === 'addSalary').length, before, 'nothing sent while an amount is empty');
    await page.locator('#salary-card').scrollIntoViewIfNeeded();
    await shot(page, 'salary-card-blank');
    await page.fill('[id$="-1"][id^=sal-d-]', '8100');
    assert.equal(money(await page.textContent('[id^=sal-net-]')), 7760, 'a benefit does not change the net');
    assert.match(await page.textContent('[id^=sal-hint-]'), /Check it against/);
    await page.click('.sal-add');
    await page.waitForFunction(() => /Salary added · .*7,760 to Bank/.test(document.getElementById('toast').textContent));
    assert.deepEqual(backend.sheets.Income.rows.slice(-2).map(r => [r[1], r[3]]), [[8000, 'Side job'], [8100, 'Side job · Housing loan interest']]);
    assert.deepEqual(backend.sheets.Expenses.rows.slice(-1).map(r => [r[1], r[2], r[12]])[0], [8100, 'Company-paid benefit', 'deduction']);
    step('blank amount: the card waits for it; a company-paid benefit is income and taken off again, the net stays');

    // a new pay day waiting again, so the lock has something to clear
    backend.api({ action: 'setSalary', name: 'Third', account: 'Bank', dayOfMonth: 1, gross: 100, startDate: ym(0) + '-01', deductions: [] });
    await page.evaluate(() => loadAll());
    await page.waitForFunction(() => /Third/.test(document.getElementById('salary-list').textContent));

    // lock clears it; no console errors
    await page.evaluate(() => lockNow());
    assert.equal(await page.evaluate(() => document.getElementById('salary-list').innerHTML + salaryPlans.length + Object.keys(salaryDrafts).length), '00');
    assert.deepEqual(errors, [], 'console errors');
    step('lock empties the card and the drafts; no console errors');
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log('\nAll salary checks passed. Requests made: ' + calls.length + ' (all to the stub).');
})().catch(e => { console.error(e); process.exit(1); });
