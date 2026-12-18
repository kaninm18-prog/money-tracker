#!/usr/bin/env node
// Browser check of Face ID unlock (js/bio.js, lockBioSeal in js/lock.js, screens in js/lockscreen.js): the real app in
// Chromium, with Chromium's virtual authenticator standing in for Face ID (a passkey with the PRF extension, as on
// iOS 18.4+). Apps Script calls answered by the real backend on the fake sheet through page.route; nothing leaves
// this machine. Run: node tests/browser/faceid-check.js   (SHOTS=/some/folder saves screenshots; don't commit them)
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

const SECRET = 'FaceSecretBankZZ';
function makeBackend() {
  const b = createBackend({ now: fixture.NOW });
  b.api({ action: 'addAccount', name: SECRET, type: 'bank', startingBalance: 1000 });
  return b;
}
let backend = makeBackend();
const calls = [];

async function newPage(browser, auth) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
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
  // Chromium's virtual authenticator: a built-in one with user verification (Face ID) and, unless auth.prf is false, PRF
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1',
    transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: auth.prf !== false,
    automaticPresenceSimulation: true } });
  // Face ID failing: the stored entry asks for a passkey this device doesn't have (as if it was deleted in Passwords).
  // (Chromium's virtual authenticator refuses every later request once user verification has failed, so that
  // can't stand in for a failed face; a real device simply asks again.)
  let saved = null;
  const face = ok => page.evaluate(([good, keep]) => {
    if (!good) { const e = JSON.parse(localStorage.getItem('moneyLockBio_v1')); localStorage.setItem('moneyLockBio_v1', JSON.stringify(Object.assign({}, e, { cred: 'AAAAAAAA' }))); return JSON.stringify(e); }
    if (keep) localStorage.setItem('moneyLockBio_v1', keep);
    return null;
  }, [ok, saved]).then(r => { if (!ok) saved = r; else saved = null; });
  return { ctx, page, errors, cdp, authenticatorId, face };
}
async function typePin(page, pin) { await page.keyboard.type(pin, { delay: 20 }); }
async function waitUnlocked(page) {
  await page.waitForFunction(() => document.getElementById('app').style.display === 'flex' && accounts.length > 0, null, { timeout: 15000 });
}
async function waitLocked(page) { await page.waitForFunction(() => document.getElementById('lock-screen').style.display !== 'none'); }
async function setupAndUnlock(page, base) {
  await page.goto(base);
  await page.fill('#script-url-input', FAKE_URL); await page.fill('#script-token-input', TOKEN);
  await page.click('text=Next: set a PIN');
  await typePin(page, PIN); await page.waitForTimeout(150); await typePin(page, PIN);
  await waitUnlocked(page);
}
async function turnOnFaceId(page, pin) {
  await page.evaluate(() => openSettings());
  await page.click('#bio-btn');
  await page.waitForFunction(() => pinFlow && pinFlow.mode === 'bio' && document.getElementById('lock-title').textContent === 'Enter your PIN to turn on Face ID');
  await typePin(page, pin || PIN);
  await page.waitForFunction(() => pinFlow && pinFlow.mode === 'bio2');
  assert.equal(await page.isVisible('#pin-pad'), false, 'only the Face ID button: a tap starts Face ID');
  await page.click('#pin-bio');
}
async function shot(page, name) { if (SHOTS) await page.waitForTimeout(500), await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
function step(name) { console.log('✓ ' + name); }

(async () => {
  const srv = await serve();
  const BASE = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();

  {
    const { ctx, page, errors, face } = await newPage(browser, {});
    await setupAndUnlock(page, BASE);
    await page.evaluate(() => openSettings());
    assert.match(await page.textContent('#bio-status'), /Unlock with Face ID instead of typing your PIN/);
    assert.equal(await page.textContent('#bio-btn'), '🙂 Turn on Face ID');
    await page.evaluate(() => closeModal('settings-modal'));
    // wrong PIN first: counted like any wrong PIN, and Face ID is not turned on
    await page.evaluate(() => openSettings());
    await page.click('#bio-btn');
    await page.waitForFunction(() => pinFlow && pinFlow.mode === 'bio' && document.getElementById('lock-title').textContent === 'Enter your PIN to turn on Face ID');
    await typePin(page, '000000');
    await page.waitForFunction(() => /Wrong PIN/.test(document.getElementById('pin-msg').textContent));
    await page.click('#pin-cancel');
    assert.equal(await page.evaluate(() => lockBioRead()), null);
    await turnOnFaceId(page);
    await page.waitForFunction(() => /Face ID is on/.test(document.getElementById('toast').textContent));
    const entry = await page.evaluate(() => localStorage.getItem('moneyLockBio_v1'));
    assert.ok(entry, 'stored on the device');
    const store = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
    assert.ok(!store.includes(PIN) && !store.includes(Buffer.from(PIN).toString('base64')), 'the PIN is not readable at rest');
    assert.ok(!store.includes(SECRET) && !store.includes(TOKEN), 'nor the data or the token');
    await page.evaluate(() => openSettings());
    assert.match(await page.textContent('#bio-status'), /Face ID is on/);
    assert.equal(await page.textContent('#bio-btn'), 'Turn off Face ID');
    await page.evaluate(() => closeModal('settings-modal'));
    step('turn on: Settings → PIN → tap Face ID; a wrong PIN is refused; only an encrypted entry is stored');

    // lock → Face ID asks by itself and unlocks: no PIN typed
    const n = calls.length;
    await page.evaluate(() => lockNow());
    await waitLocked(page);
    assert.equal(await page.isVisible('#pin-bio'), true);
    await waitUnlocked(page);
    assert.ok(calls.slice(n).some(c => c.action === 'bootstrap'), 'data loaded again after Face ID');
    assert.ok(await page.textContent('#app').then(t => t.includes(SECRET)));
    step('lock → Face ID asks by itself → unlocked, without typing the PIN');

    // Face ID fails → message; the PIN still works; tapping Face ID again works
    await face(false);
    await page.evaluate(() => lockNow());
    await waitLocked(page);
    await page.waitForFunction(() => /Use your PIN, or tap Face ID to try again/.test(document.getElementById('pin-msg').textContent), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => accounts.length), 0, 'still locked, nothing loaded');
    await shot(page, 'faceid-lock');
    await face(true);
    await page.click('#pin-bio');
    await waitUnlocked(page);
    await page.evaluate(() => lockNow()); await waitLocked(page); await waitUnlocked(page);   // (asks by itself again)
    await face(false);
    await page.evaluate(() => lockNow());
    await waitLocked(page);
    await page.waitForFunction(() => /tap Face ID to try again/.test(document.getElementById('pin-msg').textContent), null, { timeout: 15000 });
    await typePin(page, PIN);
    await waitUnlocked(page);
    await face(true);
    step('Face ID fails → stays locked with a message; the PIN or another tap unlocks');

    // Change PIN turns Face ID off (the entry holds the old PIN)
    await page.evaluate(() => startChangePin());
    await typePin(page, PIN); await page.waitForTimeout(150); await typePin(page, PIN2); await page.waitForTimeout(150); await typePin(page, PIN2);
    await page.waitForFunction(() => /Face ID was turned off/.test(document.getElementById('toast').textContent), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => lockBioRead()), null);
    await page.evaluate(() => lockNow());
    await waitLocked(page);
    assert.equal(await page.isVisible('#pin-bio'), false, 'no Face ID button once it is off');
    await typePin(page, PIN2);
    await waitUnlocked(page);
    step('Change PIN turns Face ID off; the new PIN unlocks');

    // turn on again, then off from Settings
    await turnOnFaceId(page, PIN2);
    await page.waitForFunction(() => /Face ID is on/.test(document.getElementById('toast').textContent));
    page.once('dialog', d => d.accept());
    await page.evaluate(() => openSettings());
    await page.click('#bio-btn');
    assert.equal(await page.evaluate(() => lockBioRead()), null);
    assert.equal(await page.textContent('#bio-btn'), '🙂 Turn on Face ID');
    await page.evaluate(() => closeModal('settings-modal'));
    step('Settings → Turn off Face ID removes it');

    // Forgot PIN wipes the Face ID entry with everything else
    await turnOnFaceId(page, PIN2);
    await page.waitForFunction(() => /Face ID is on/.test(document.getElementById('toast').textContent));
    await face(false);
    await page.evaluate(() => lockNow());
    await waitLocked(page);
    page.once('dialog', d => d.accept());
    await page.click('#pin-forgot');
    await page.waitForFunction(() => document.getElementById('setup-screen').style.display !== 'none');
    assert.equal(await page.evaluate(() => localStorage.getItem('moneyLockBio_v1')), null);
    step('Forgot PIN erases the Face ID entry too');
    assert.deepEqual(errors, [], 'console errors');
    await ctx.close();
  }

  // a device without PRF (e.g. iOS before 18.4): Face ID is not turned on, the PIN keeps working
  {
    backend = makeBackend();
    const { ctx, page, errors } = await newPage(browser, { prf: false });
    await setupAndUnlock(page, BASE);
    await turnOnFaceId(page);
    await page.waitForFunction(() => /can't use Face ID for the app \(it needs iOS or iPadOS 18\.4 or newer\)/.test(document.getElementById('pin-msg').textContent), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => lockBioRead()), null);
    await page.click('#pin-cancel');
    await page.evaluate(() => lockNow());
    await waitLocked(page);
    assert.equal(await page.isVisible('#pin-bio'), false);
    await typePin(page, PIN);
    await waitUnlocked(page);
    assert.deepEqual(errors, [], 'console errors');
    await ctx.close();
    step('no PRF on the device: a clear message, nothing stored, the PIN works');
  }

  await browser.close();
  srv.close();
  console.log('\nAll Face ID checks passed. Requests made: ' + calls.length + ' (all to the stub).');
})().catch(e => { console.error(e); process.exit(1); });
