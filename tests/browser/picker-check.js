#!/usr/bin/env node
// Browser check of the category and account fields of the expense and income forms (js/core.js setPick / openPicker):
// the form fits a phone, each field opens its own window, the accounts used most come first, the choice is saved, an
// edit shows it, lock clears it. The real app in Chromium on the fake sheet; nothing leaves this machine.
// Run: node tests/browser/picker-check.js (SHOTS=dir saves shots)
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
    try { out = backend.api(Object.assign({}, body)); } catch (e) { out = { ok: false, error: String(e) }; }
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
  // many categories and accounts; "Zeta" is used most, then the card; "Alpha" once (not enough to count)
  const today = ym(0) + '-' + String(new Date().getDate()).padStart(2, '0');
  for (let k = 1; k <= 18; k++) backend.api({ action: 'addCategory', name: 'Category number ' + k, icon: '🧾' });
  ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'].forEach(n => backend.api({ action: 'addAccount', name: n, type: 'bank', startingBalance: 0 }));
  backend.api({ action: 'addAccount', name: 'Dollars', type: 'bank', startingBalance: 0, currency: 'USD', rate: 30 });
  const spend = (account, n) => { for (let k = 0; k < n; k++) backend.api({ action: 'addExpense', date: today, amount: 50 + k, category: 'Category number 2', account, note: 'x' + k }); };
  spend('Zeta', 5); spend(SECRET, 3); spend('Alpha', 1);

  for (const theme of ['light', 'dark']) {
    const { ctx, page, errors } = await newPage(browser, { colorScheme: theme });
    await setupAndUnlock(page, BASE);
    await page.evaluate(() => openExpenseForm());
    await page.waitForTimeout(400);
    const h = await page.evaluate(() => { const m = document.querySelector('#expense-modal .modal'); return [m.scrollHeight, m.clientHeight]; });
    assert.ok(h[0] <= h[1] + 1, 'the whole form fits the screen without scrolling (' + h + ')');
    assert.match(await page.textContent('#fe-cat'), /Choose/);
    const fh = await page.evaluate(() => ['fe-cat', 'fe-acct'].map(i => document.getElementById(i).offsetHeight));
    assert.ok(fh.every(x => x < 55), 'one-line fields (' + fh + ')');
    await page.fill('#fe-amount', '77');
    await page.click('#save-expense-btn');
    assert.match(await page.textContent('#toast'), /Select a category/);
    await shot(page, 'expense-form-' + theme);

    await page.click('#fe-cat');
    await page.waitForSelector('#pick-modal.open');
    await shot(page, 'pick-category-' + theme);
    await page.locator('#pick-modal .cat-option', { hasText: 'Category number 17' }).click();
    assert.equal(await page.locator('#pick-modal.open').count(), 0, 'closes after a choice');
    assert.match(await page.textContent('#fe-cat'), /Category number 17/);

    await page.click('#fe-acct');
    const heads = await page.$$eval('#pick-modal .pick-head', e => e.map(x => x.textContent));
    assert.deepEqual(heads, ['Used most', 'All others']);
    const names = await page.$$eval('#pick-modal .acct-option', e => e.map(x => x.dataset.name));
    assert.deepEqual(names.slice(0, 2), ['Zeta', SECRET], 'most used first');
    assert.equal(new Set(names).size, names.length, 'each account once');
    assert.equal(names.length, await page.evaluate(() => accounts.length));
    assert.equal(names[2], 'Alpha', 'the others in the usual order');
    await shot(page, 'pick-account-' + theme);
    // cancel keeps the form; a foreign account changes the currency of the amount
    await page.click('#pick-modal >> text=Cancel');
    assert.match(await page.textContent('#fe-acct'), /Choose/);
    await page.click('#fe-acct'); await page.click('#pick-modal [data-name="Dollars"]');
    assert.equal(await page.textContent('#fe-amount-label'), 'Amount (USD)');
    await page.click('#fe-acct');
    assert.equal(await page.getAttribute('#pick-modal .acct-option.selected', 'data-name'), 'Dollars');
    await page.click('#pick-modal [data-name="Zeta"]');
    await page.click('#save-expense-btn');
    await page.waitForFunction(() => !document.querySelector('#expense-modal.open'));
    const sent = calls.filter(c => c.action === 'addExpense').pop();
    assert.deepEqual([sent.category, sent.account, sent.amount], ['Category number 17', 'Zeta', 77]);
    await page.waitForFunction(() => transactions.some(t => t.amount === 77));
    await page.evaluate(() => openEditExpense(transactions.filter(t => t.amount === 77)[0].rowIndex));
    assert.match(await page.textContent('#fe-cat'), /Category number 17/); assert.match(await page.textContent('#fe-acct'), /Zeta/);
    await page.evaluate(() => { deleteTxn('expense', editingExpenseRow, 'expense-modal'); });
    await page.waitForFunction(() => !transactions.some(t => t.amount === 77));
    step(theme + ': expense form fits; category and account in their own windows, most used accounts first; saved and shown on edit');

    await page.evaluate(() => openIncomeForm());
    await page.fill('#fi-amount', '88');
    await page.click('#fi-cat'); await page.click('#pick-modal [data-name="Bonus"]');
    await page.click('#fi-acct');
    assert.equal(await page.locator('#pick-modal .pick-head').count(), 0);
    await page.click('#pick-modal [data-name="Beta"]');
    await page.click('#save-income-btn');
    await page.waitForFunction(() => !document.querySelector('#income-modal.open'));
    const inc = calls.filter(c => c.action === 'addIncome').pop();
    assert.deepEqual([inc.category, inc.account, inc.amount], ['Bonus', 'Beta', 88]);
    await page.waitForFunction(() => transactions.some(t => t.amount === 88));
    await page.evaluate(() => { deleteTxn('income', transactions.filter(t => t.amount === 88)[0].rowIndex, 'income-modal'); });
    await page.waitForFunction(() => !transactions.some(t => t.amount === 88));
    await page.evaluate(() => { openExpenseForm(); openPicker('fe-acct'); });
    await page.evaluate(() => lockNow());
    assert.equal(await page.evaluate(() => /Zeta/.test(document.body.innerHTML)), false, 'lock clears the window');
    assert.deepEqual(errors, [], 'console errors');
    step(theme + ': income form the same; lock clears it; no console errors');
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log('\nAll picker checks passed. Requests made: ' + calls.length + ' (all to the stub).');
})().catch(e => { console.error(e); process.exit(1); });
