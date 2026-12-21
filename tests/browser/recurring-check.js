#!/usr/bin/env node
// Browser check of recurring expenses whose amount changes each time (AskAmount, src/03_recurring.gs): set one up in
// Settings, the dashboard's "Bills to enter" card on the due date, Add (becomes the expense), No bill this month, an old
// backend, lock clears it. The real app in Chromium; Apps Script answered by the real backend on the fake sheet
// through page.route, so nothing leaves this machine. Run: node tests/browser/recurring-check.js (SHOTS=dir saves shots)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createBackend, TOKEN } = require('../harness');
const fixture = require('../fixtures/unlinked');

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
    if (oldBackend && /Recurring$/.test(body.action) && /^(fill|skip)/.test(body.action)) out = { ok: false, error: 'Unknown action: ' + body.action };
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

  {
    const { ctx, page, errors } = await newPage(browser);
    await setupAndUnlock(page, BASE);
    // Settings → add a recurring expense, amount changes each time, due on the 1st (so it is due this month)
    await page.evaluate(() => { openSettings(); openRecurring(); });
    assert.equal(await page.textContent('#rec-amount-label'), 'Amount (฿)');
    await page.fill('#rec-desc', 'Electricity');
    await page.click('label.toggle:has(#rec-ask)');
    assert.equal(await page.isChecked('#rec-ask'), true);
    assert.equal(await page.textContent('#rec-amount-label'), 'Usual amount (฿, optional)');
    assert.equal(await page.isVisible('#rec-ask-hint'), true);
    await page.fill('#rec-day', '1');
    await page.selectOption('#rec-acct', SECRET);
    const cat = await page.$eval('#rec-cat', s => s.options[1].value);
    await page.selectOption('#rec-cat', cat);
    await page.fill('#rec-start', ym(0) + '-01');
    await page.click('#rec-save-btn');
    await page.waitForFunction(() => !document.querySelector('#rec-modal.open'));
    const saved = calls.filter(c => c.action === 'addRecurring').pop();
    assert.equal(saved.askAmount, true); assert.equal(saved.amount, 0);
    await page.waitForFunction(() => document.getElementById('ask-card').style.display !== 'none', null, { timeout: 10000 });
    assert.match(await page.textContent('#ask-list'), new RegExp('Electricity.*Due 1 .* · ' + cat + ' · ' + SECRET));
    assert.match(await page.textContent('#settings-recurring'), /Electricity.*Ask each time/);
    await page.evaluate(() => closeModal('settings-modal'));
    await page.locator('#ask-card').scrollIntoViewIfNeeded();
    await shot(page, 'ask-card');
    step('Settings: "Amount changes each time" saves without an amount; the dashboard asks for it on the due date');

    // Add the amount → it becomes the expense; the card goes; Upcoming Bills shows next month at ~last amount
    await page.click('.ask-add');
    assert.match(await page.textContent('#toast'), /Enter the amount/);
    await page.fill('.ask-amount', '1234.5');
    await page.click('.ask-add');
    await page.waitForFunction(() => /Added .*1,234\.5 · Electricity/.test(document.getElementById('toast').textContent));
    await page.waitForFunction(() => document.getElementById('ask-card').style.display === 'none');
    const exp = backend.sheets.Expenses.rows.slice(1);
    assert.equal(exp.length, 1);
    assert.deepEqual([exp[0][0], exp[0][1], exp[0][2], exp[0][3], exp[0][4]], [ym(0) + '-01', 1234.5, cat, 'Electricity', SECRET]);
    assert.ok(await page.textContent('#recent-list').then(t => /Electricity/.test(t)), 'in the recent list');
    const up = await page.textContent('#upcoming-list');
    if (up) assert.ok(!/Electricity.*—/.test(up));
    step('Add: the amount becomes the expense on the due date (category, account, note); the card goes away');

    // Several months waiting; No bill this month; an old backend
    backend.api({ action: 'addRecurring', description: 'Water', askAmount: true, dayOfMonth: 1, category: cat, account: 'Bank', startDate: ym(-1) + '-01' });
    await page.evaluate(() => loadAll());
    await page.waitForFunction(() => /Water.*1 more month waiting/.test(document.getElementById('ask-list').textContent), null, { timeout: 10000 });
    oldBackend = true;
    await page.fill('.ask-amount', '300');
    await page.click('.ask-add');
    await page.waitForFunction(() => /Update the backend first/.test(document.getElementById('toast').textContent));
    oldBackend = false;
    page.once('dialog', d => d.accept());
    await page.click('.ask-skip');
    await page.waitForFunction(() => /Skipped Water/.test(document.getElementById('toast').textContent));
    await page.waitForFunction(() => /Water/.test(document.getElementById('ask-list').textContent) && !/more month/.test(document.getElementById('ask-list').textContent));
    assert.equal(backend.sheets.Expenses.rows.length - 1, 1, 'skipping adds nothing');
    step('oldest month first, "N more months waiting"; No bill this month adds nothing; an old backend is told to update');

    // lock clears the card; no sideways scroll; no console errors
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no sideways scroll (' + sw + ')');
    await page.evaluate(() => lockNow());
    assert.equal(await page.evaluate(() => document.getElementById('ask-list').innerHTML + recurringExpenses.length), '0');
    assert.deepEqual(errors, [], 'console errors');
    step('390 px fits; lock empties the card; no console errors');
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log('\nAll recurring checks passed. Requests made: ' + calls.length + ' (all to the stub).');
})().catch(e => { console.error(e); process.exit(1); });
