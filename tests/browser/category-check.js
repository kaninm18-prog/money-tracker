#!/usr/bin/env node
// Browser check of the category detail (getCategoryDetail): open it from a dashboard category and from the year
// review; this month against the usual month, the last 12 months, every expense (project ones marked, not counted);
// tap one to edit it; an old backend; lock clears it; 390 px light and dark. The real app in Chromium; Apps Script
// answered by the real backend on the fake sheet via page.route. Run: node tests/browser/category-check.js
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

const SECRET = 'GroceryNoteZZQ';
const ym = (k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
function makeBackend() {
  const b = createBackend();                       // real clock: the app and the backend agree on "this month"
  b.api({ action: 'addAccount', name: 'Bank', type: 'bank', startingBalance: 50000 });
  b.api({ action: 'addProject', name: 'Japan trip', budget: 0 });
  const exp = (date, amount, note, projectId) => b.api({ action: 'addExpense', date, amount, category: 'Food & Dining', account: 'Bank', note, projectId: projectId || '' });
  exp(ym(-2) + '-05', 600, 'Two months ago');
  exp(ym(-1) + '-05', 900, SECRET);
  exp(ym(0) + '-01', 1200, 'This month');
  exp(ym(0) + '-01', 5000, 'Sushi on the trip', 'Japan trip');
  b.api({ action: 'addExpense', date: ym(0) + '-01', amount: 77, category: 'Shopping', account: 'Bank', note: 'Not food' });
  return b;
}
let backend = makeBackend();
let oldBackend = false;
const calls = [];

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
    if (oldBackend && body.action === 'getCategoryDetail') out = { ok: false, error: 'Unknown action: getCategoryDetail' };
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
const opened = page => page.waitForFunction(() => document.querySelector('#category-detail-modal.open') && !document.querySelector('#cd-body .spinner') && categoryDetail, null, { timeout: 15000 });
async function shot(page, name) { if (SHOTS) await page.waitForTimeout(500), await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
function step(name) { console.log('✓ ' + name); }

(async () => {
  const srv = await serve();
  const BASE = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();

  {
    const { ctx, page, errors } = await newPage(browser);
    await setupAndUnlock(page, BASE);
    const netWorth = await page.textContent('#header-networth');
    const row = page.locator('#cat-breakdown .cat-row', { hasText: 'Food & Dining' });
    // (diagnostic, temporary) which part of the dashboard changes height, frame by frame?
    const trace = await page.evaluate(() => new Promise(res => {
      const parts = [...document.querySelectorAll('#page-dashboard > *, .header > *, .app-header > *')], out = [];
      let n = 0;
      const tick = () => {
        out.push(parts.map(e => (e.id || e.className || e.tagName).toString().slice(0, 18) + ':' + Math.round(e.getBoundingClientRect().height)).join(' '));
        if (++n < 30) requestAnimationFrame(tick); else res({ seq: out, fonts: document.fonts.status, fams: [...document.fonts].map(f => f.family + '/' + f.status).join(',') });
      };
      requestAnimationFrame(tick);
    }));
    if (new Set(trace.seq).size > 1) {
      const seq = trace.seq, first = seq[0].split(' ');
      console.log('MOVING fonts=' + trace.fonts + ' [' + trace.fams + ']');
      seq.slice(0, 8).forEach((l, i) => console.log('FRAME ' + i + ': ' + l.split(' ').filter((x, j) => x !== first[j] || i === 0).join(' ')));
    }
    await row.scrollIntoViewIfNeeded();
    await row.click({ timeout: 10000 }).catch(async e => {      // if it ever moves, say where to, so the cause can be found
      const pos = [];
      for (let i = 0; i < 8; i++) { pos.push(await row.evaluate(el => { const b = el.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.left), Math.round(b.width), Math.round(b.height)].join(','); })); await page.waitForTimeout(150); }
      console.log('cat-row positions over 1.2 s:', pos.join(' | '), '· scrollY', await page.evaluate(() => scrollY), '· requests', calls.map(c => c.action).join(','));
      throw e;
    });
    await opened(page);
    assert.match(await page.textContent('#cd-title'), /Food & Dining/);
    const body = await page.textContent('#cd-body');
    const money = n => page.evaluate(x => fmtMoney(x), n);
    assert.ok(body.includes('This month' + (await money(1200))), 'this month, without the project expense');
    assert.ok(body.includes('Usual month' + (await money(750))), 'the average of the 2 months before');
    assert.match(body, /average of 2 months/);
    assert.match(body, /more than usual/);
    assert.match(body, new RegExp('3 expenses · .* in total · plus .* in projects \\(1\\), not counted above'));
    assert.equal(await page.locator('#cd-body .cd-bar').count(), 12, 'the last 12 months');
    const items = await page.$$eval('#cd-body .txn-item', es => es.map(e => e.textContent));
    assert.equal(items.length, 4, 'every Food & Dining expense, the project one too');
    assert.ok(items.some(t => /Japan trip/.test(t)), 'the project one is marked');
    assert.ok(!items.some(t => /Not food/.test(t)), 'other categories are left out');
    assert.match(items[items.length - 1], /Two months ago/, 'newest first');
    await shot(page, 'category-light');
    step('dashboard category → this month vs the usual month, 12 months, every expense (project marked, not counted)');

    // tap an older one → its edit form, prefilled
    await page.click('#cd-body .txn-item:has-text("' + SECRET + '")');
    await page.waitForFunction(() => document.querySelector('#expense-modal.open'));
    assert.equal(+(await page.inputValue('#fe-amount')), 900);
    assert.equal(await page.evaluate(() => document.getElementById('category-detail-modal').classList.contains('open')), false);
    await page.evaluate(() => closeModal('expense-modal'));
    step('tapping an expense from an older month opens it for editing');

    // from the year review: it closes, the category opens on top
    await page.evaluate(y => showAnnualSummary(y), +ym(0).slice(0, 4));
    await page.waitForSelector('#annual-summary-content .annual-cat-row');
    await page.click('#annual-summary-content .annual-cat-row:has-text("Food & Dining")');
    await opened(page);
    assert.equal(await page.evaluate(() => document.getElementById('annual-summary-modal').classList.contains('open')), false);
    await page.evaluate(() => closeModal('category-detail-modal'));
    // a category never used; an old backend
    await page.evaluate(() => openCategoryDetail('Travel'));
    await opened(page);
    assert.match(await page.textContent('#cd-body'), /Nothing spent in this category yet/);
    await page.evaluate(() => closeModal('category-detail-modal'));
    oldBackend = true;
    await page.evaluate(() => openCategoryDetail('Food & Dining'));
    await page.waitForFunction(() => /Redeploy Apps Script to see category details/.test(document.getElementById('toast').textContent));
    oldBackend = false;
    await page.evaluate(() => closeModal('category-detail-modal'));
    assert.equal(await page.textContent('#header-networth'), netWorth, 'viewing changes nothing');
    step('from the year review too; an unused category says so; an old backend gets a redeploy message');

    // lock clears it
    await page.evaluate(() => openCategoryDetail('Food & Dining'));
    await opened(page);
    await page.evaluate(() => lockNow());
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    assert.ok(!html.includes(SECRET), 'nothing left on the page after lock');
    assert.equal(await page.evaluate(() => categoryDetail), null);
    assert.ok(!(await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).includes(SECRET));
    assert.deepEqual(errors, [], 'console errors');
    step('lock empties the view and categoryDetail; nothing in plain localStorage');
    await ctx.close();
  }

  for (const scheme of ['light', 'dark']) {
    backend = makeBackend();
    const { ctx, page, errors } = await newPage(browser, { colorScheme: scheme });
    await setupAndUnlock(page, BASE);
    await page.evaluate(() => openCategoryDetail('Food & Dining'));
    await opened(page);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(sw <= 390, 'no sideways scroll (' + sw + ')');
    const over = await page.$$eval('#cd-body .pd-row, #cd-body .txn-item, #cd-body .cd-bars', es => es.filter(e => e.getBoundingClientRect().right > 390.5).length);
    assert.equal(over, 0, 'rows fit the screen');
    await shot(page, 'category-' + scheme);
    assert.deepEqual(errors, [], 'console errors (' + scheme + ')');
    await ctx.close();
  }
  step('390 px light and dark: everything fits, no console errors');

  await browser.close();
  srv.close();
  console.log('\nAll category checks passed. Requests made: ' + calls.length + ' (all to the stub).');
})().catch(e => { console.error(e); process.exit(1); });
