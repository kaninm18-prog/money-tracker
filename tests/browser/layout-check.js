#!/usr/bin/env node
// Browser check of the layout on a phone (390 px) and a laptop (1280 px), measured: on a laptop the content is wider,
// the dashboard has two columns, forms are centred windows, the menu is a compact bar and charts don't blow up their
// text; on a phone everything stays as it was (one column, full-width menu, forms from the bottom). The real app in
// Chromium; Apps Script answered by the real backend on the fake sheet. Run: node tests/browser/layout-check.js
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
async function shotL(page, name) { if (SHOTS) await page.waitForTimeout(500), await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
function step(name) { console.log('✓ ' + name); }

const box = (page, sel) => page.$eval(sel, el => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) }; });
const svgScale = (page, sel) => page.$eval(sel + ' svg', s => s.getBoundingClientRect().width / s.viewBox.baseVal.width);

(async () => {
  const srv = await serve();
  const BASE = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();

  for (const scheme of ['light', 'dark']) {
    backend = makeBackend();
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 800 }, colorScheme: scheme });
    await setupAndUnlock(page, BASE);
    await page.waitForTimeout(400);
    const main = await box(page, 'main');
    assert.ok(main.w >= 1000 && main.w <= 1120, 'content up to 1120 px wide (' + main.w + ')');
    const trend = await box(page, '#trend-card'), recent = await box(page, '#recent-list');
    assert.ok(recent.x > trend.r, 'dashboard in two columns: recent activity beside the trend (' + trend.r + ' / ' + recent.x + ')');
    const sum = await box(page, '.month-summary');
    assert.ok(sum.w > 900, 'the month numbers across both columns');
    const acc = await box(page, '.account-card');
    assert.ok(Math.abs(acc.x - (main.x + 24)) <= 2, 'account cards line up with the content (' + acc.x + ' vs ' + (main.x + 24) + ')');
    const nav = await box(page, '.bottom-nav');
    assert.ok(nav.w <= 600 && Math.abs(nav.x + nav.w / 2 - 640) <= 2 && nav.b < 800, 'the menu is a compact bar in the middle');
    assert.ok(await svgScale(page, '#trend-chart') <= 1.31, 'the trend chart\'s text grows at most 1.3×');
    await page.evaluate(() => showPage('accounts'));
    await page.waitForSelector('#nw-chart svg');
    assert.ok(await svgScale(page, '#nw-chart') <= 1.31, 'the net-worth chart too (drawn again when its page shows)');
    // step 2: Transactions with the filters on the left; Accounts with the chart beside the list; Projects as cards
    await page.evaluate(() => showPage('transactions'));
    await page.waitForSelector('#transactions-list .txn-item');
    const tabs = await box(page, '#page-transactions > .type-tabs'), search = await box(page, '#page-transactions > .search-wrap'), list = await box(page, '#transactions-list');
    assert.ok(list.x > tabs.r && tabs.w <= 300 && search.y - tabs.b < 30, 'transactions: the filters together on the left, the list beside them');
    await page.evaluate(() => showPage('accounts'));
    const nwc = await box(page, '#nw-card'), accl = await box(page, '#accounts-page-list');
    assert.ok(accl.x > nwc.r, 'accounts: the chart on the left, the accounts beside it');
    await page.evaluate(() => { showPage('projects'); setProjectsTab('projects'); });
    const pb = await box(page, '#proj-panel-projects > .btn');
    assert.ok(pb.w < 400, 'projects: the + button is not a full-width bar');
    await page.evaluate(() => { showPage('dashboard'); openExpenseForm(); });
    await page.waitForTimeout(400);
    const m = await box(page, '#expense-modal .modal');
    assert.ok(m.y >= 20 && m.b <= 780 && m.w <= 560 && Math.abs(m.x + m.w / 2 - 640) <= 2, 'forms are a centred window (' + JSON.stringify(m) + ')');
    assert.equal(await page.isVisible('#expense-modal .modal-handle'), false, 'no sheet handle on a window');
    await page.evaluate(() => { closeModal('expense-modal'); showAnnualSummary(new Date().getFullYear()); });
    await page.waitForSelector('#annual-summary-content .annual-cat-row');
    const yr = await box(page, '.annual-modal');
    assert.ok(yr.w <= 760 && yr.y >= 10, 'the year review: a window, top showing (' + JSON.stringify(yr) + ')');
    await page.evaluate(() => closeAnnualSummary());
    for (const p of ['dashboard', 'transactions', 'accounts', 'projects']) {
      await page.evaluate(x => showPage(x), p);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 1280), 'no sideways scroll on ' + p);
    }
    if (process.env.SHOTS) { await page.evaluate(() => showPage('dashboard')); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.SHOTS, 'layout-1280-' + scheme + '.png') }); }
    assert.deepEqual(errors, [], 'console errors');
    await ctx.close();
  }
  console.log('✓ laptop (1280 px), light and dark: wider content, two dashboard columns, centred forms and year review, compact menu, charts at most 1.3×; Transactions with filters on the left, Accounts with the chart beside the list, Projects as cards');

  {
    backend = makeBackend();
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } });
    await setupAndUnlock(page, BASE);
    await page.waitForTimeout(400);
    const trend = await box(page, '#trend-card'), recent = await box(page, '#recent-list');
    assert.ok(recent.y > trend.b && Math.abs(recent.x - trend.x) <= 20, 'one column');
    const nav = await box(page, '.bottom-nav');
    assert.ok(nav.x === 0 && nav.w === 390 && nav.b === 844, 'full-width menu at the bottom');
    const sc = await page.$eval('#trend-chart svg', s => s.viewBox.baseVal.width);
    assert.equal(sc, 340, 'charts drawn as before');
    await page.evaluate(() => openExpenseForm());
    await page.waitForTimeout(400);
    const m = await box(page, '#expense-modal .modal');
    assert.ok(Math.abs(m.b - 844) <= 1 && m.w === 390, 'forms slide up from the bottom, full width');
    assert.equal(await page.isVisible('#expense-modal .modal-handle'), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
    await page.evaluate(() => { closeModal('expense-modal'); showPage('transactions'); });
    await page.waitForSelector('#transactions-list .txn-item');
    const tabs = await box(page, '#page-transactions > .type-tabs'), list = await box(page, '#transactions-list');
    assert.ok(list.y > tabs.b && Math.abs(list.x - tabs.x) <= 2, 'transactions: one column (filters above the list)');
    await page.evaluate(() => showPage('accounts'));
    const nwc = await box(page, '#nw-card'), accl = await box(page, '#accounts-page-list');
    assert.ok(accl.y > nwc.b, 'accounts: one column');
    assert.deepEqual(errors, [], 'console errors');
    await ctx.close();
  }
  console.log('✓ phone (390 px): unchanged — one column, full-width menu, forms from the bottom, charts as before');

  await browser.close();
  srv.close();
  console.log('\nAll layout checks passed. Requests made: ' + calls.length + ' (all to the stub).');
})().catch(e => { console.error(e); process.exit(1); });
