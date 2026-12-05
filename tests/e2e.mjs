import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createStaticServer } from '../scripts/serve.mjs';

const BROWSER_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);

function findBrowser() {
  for (const p of BROWSER_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No headless Chrome/Edge executable found. Set CHROME_PATH.');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForDebugger(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for Chrome DevTools Protocol');
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.events = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method && this.events.has(msg.method)) {
        for (const fn of this.events.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }
  async navigate(url) {
    const loaded = new Promise((resolve) => {
      const handler = () => resolve();
      this.on('Page.loadEventFired', handler);
    });
    await this.send('Page.navigate', { url });
    await loaded;
    await this.waitFor(`Boolean(document.querySelector('#app-view > *'))`);
  }
  async waitFor(expr, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await this.eval(expr)) return;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error(`Timed out waiting for: ${expr}`);
  }
  async screenshot(outPath) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
  }
  close() { this.ws.close(); }
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return new CDPClient(ws);
}

const server = createStaticServer();
const subpathServer = createStaticServer({ basePath: '/personal-os-pwa' });
const port = await getFreePort();
const subpathPort = await getFreePort();
const debugPort = await getFreePort();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-os-e2e-'));
const captureDir = process.env.CAPTURE_SCREENSHOTS ? path.resolve('.tmp/screenshots') : null;

await new Promise((r) => server.listen(port, '127.0.0.1', r));
await new Promise((r) => subpathServer.listen(subpathPort, '127.0.0.1', r));

const chrome = spawn(findBrowser(), [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  'about:blank',
], { stdio: 'ignore' });

const baseUrl = `http://127.0.0.1:${port}`;
const consoleErrors = [];
let cdp;

try {
  const wsUrl = await waitForDebugger(debugPort);
  cdp = await connectCdp(wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  });
  cdp.on('Runtime.exceptionThrown', (p) => consoleErrors.push(p.exceptionDetails?.text || 'Uncaught exception'));
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') consoleErrors.push(p.args.map((a) => a.value || a.description).join(' '));
  });

  // 1. URL query routing check
  for (const [query, expectedView] of [
    ['?view=morning', 'morning'],
    ['?view=domino', 'domino'],
    ['?view=scorecard', 'scorecard'],
    ['?view=night', 'night'],
    ['?view=sunday', 'sunday'],
    ['?view=nonexistent', 'morning'],
  ]) {
    await cdp.navigate(`${baseUrl}/${query}`);
    const active = await cdp.eval(`document.querySelector('.nav-btn[aria-current="page"]')?.dataset.view`);
    assert.equal(active, expectedView, `Route ${query} should activate ${expectedView}`);
  }

  // 2. Tap target audit (>= 48x48px)
  await cdp.navigate(`${baseUrl}/?view=morning`);
  const smallTargets = await cdp.eval(`
    [...document.querySelectorAll('button, .nav-btn, .check-wrap')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (r.width < 48 || r.height < 48);
    }).map(el => ({ text: el.textContent.trim(), w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }))
  `);
  assert.deepEqual(smallTargets, [], `All interactive tap targets must be >= 48x48px: ${JSON.stringify(smallTargets)}`);

  // 3. Morning capture + autosave + persistence across reload
  const grat3Ph = await cdp.eval(`document.querySelector('#grat-2').placeholder`);
  assert.equal(grat3Ph, 'One ordinary/mundane thing');

  await cdp.eval(`(() => {
    const setVal = (sel, val) => { const el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('blur')); };
    setVal('#p1', 'Finish Personal OS v1');
    setVal('#p2', 'Run offline verification');
    setVal('#morning-dump', 'Clear desk before deep work');
    setVal('#grat-2', 'Warm morning coffee');
    const cb = document.querySelector('[data-p-done="1"]');
    cb.checked = true; cb.dispatchEvent(new Event('change'));
  })()`);
  await cdp.waitFor(`document.querySelector('#save-status').textContent.startsWith('Saved ')`);
  if (captureDir) await cdp.screenshot(path.join(captureDir, '01-morning.png'));

  await cdp.navigate(`${baseUrl}/?view=morning`);
  const morningPersisted = await cdp.eval(`({
    p1: document.querySelector('#p1').value,
    p1Done: document.querySelector('[data-p-done="1"]').checked,
    dump: document.querySelector('#morning-dump').value,
    g3: document.querySelector('#grat-2').value,
  })`);
  assert.deepEqual(morningPersisted, {
    p1: 'Finish Personal OS v1',
    p1Done: true,
    dump: 'Clear desk before deep work',
    g3: 'Warm morning coffee',
  });

  // 4. Domino view + Pinned Rules Drawer edit & persistence
  await cdp.navigate(`${baseUrl}/?view=domino`);
  assert.equal(await cdp.eval(`document.querySelector('#p1').value`), 'Finish Personal OS v1');
  assert.equal(await cdp.eval(`document.querySelector('#morning-dump')`), null);
  if (captureDir) await cdp.screenshot(path.join(captureDir, '02-domino.png'));

  await cdp.eval(`document.querySelector('#domino-rules-btn').click()`);
  assert.equal(await cdp.eval(`document.querySelector('#rules-drawer').hidden`), false);
  await cdp.eval(`document.querySelector('#toggle-rules-edit').click()`);
  await cdp.eval(`(() => {
    const el = document.querySelector('#rules-nottodo');
    el.value = 'No doomscrolling\\nNo 3rd domino';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('blur'));
  })()`);
  await cdp.waitFor(`document.querySelector('#save-status').textContent.startsWith('Saved ')`);
  await cdp.eval(`document.querySelector('#close-rules-btn').click()`);

  await cdp.navigate(`${baseUrl}/?view=domino`);
  await cdp.eval(`document.querySelector('#open-rules-btn').click()`);
  const savedRules = await cdp.eval(`[...document.querySelectorAll('#rules-body li')].map(li => li.textContent)`);
  assert.ok(savedRules.includes('No doomscrolling'), 'Edited Not-To-Do rule should persist');
  if (captureDir) await cdp.screenshot(path.join(captureDir, '03-rules-drawer.png'));
  await cdp.eval(`document.querySelector('#close-rules-btn').click()`);

  // 5. Scorecard + Date Switcher + Never-Miss-Twice warning
  await cdp.navigate(`${baseUrl}/?view=scorecard`);
  // Before yesterday has a record, zero warnings must be visibly rendered
  assert.equal(await cdp.eval(`[...document.querySelectorAll('.nmt-badge')].filter(el => getComputedStyle(el).display !== 'none').length`), 0);
  // Step to yesterday and log dailySweat=true (bedtimeOnTime remains false)
  await cdp.eval(`document.querySelector('[data-step="-1"]').click()`);
  await cdp.waitFor(`!document.querySelector('[data-jump-today]').disabled`);
  await cdp.eval(`(() => { const cb = document.querySelector('[data-habit="dailySweat"]'); cb.checked = true; cb.dispatchEvent(new Event('change')); })()`);
  await cdp.waitFor(`document.querySelector('#save-status').textContent.startsWith('Saved ')`);
  // Jump back to Today
  await cdp.eval(`document.querySelector('[data-jump-today]').click()`);
  await cdp.waitFor(`document.querySelector('[data-jump-today]').disabled`);
  await cdp.waitFor(`getComputedStyle(document.querySelector('[data-warn="bedtimeOnTime"]')).display !== 'none'`);
  assert.equal(await cdp.eval(`getComputedStyle(document.querySelector('[data-warn="dailySweat"]')).display`), 'none');
  assert.equal(await cdp.eval(`document.querySelector('[data-warn="bedtimeOnTime"]').textContent`), "Missed yesterday — don't miss twice");
  if (captureDir) await cdp.screenshot(path.join(captureDir, '04-scorecard-nmt.png'));
  // Checking bedtimeOnTime clears its warning immediately
  await cdp.eval(`(() => { const cb = document.querySelector('[data-habit="bedtimeOnTime"]'); cb.checked = true; cb.dispatchEvent(new Event('change')); })()`);
  assert.equal(await cdp.eval(`getComputedStyle(document.querySelector('[data-warn="bedtimeOnTime"]')).display`), 'none');

  // 6. Night Wind-Down + Tomorrow's 2 Priorities saved to tomorrow
  await cdp.navigate(`${baseUrl}/?view=night`);
  await cdp.eval(`(() => {
    const setVal = (sel, val) => { const el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('blur')); };
    setVal('#night-dump', 'Send status update tomorrow morning');
    setVal('#p1', 'Tomorrow Big Domino 1');
  })()`);
  await cdp.waitFor(`document.querySelector('#save-status').textContent.startsWith('Saved ')`);
  if (captureDir) await cdp.screenshot(path.join(captureDir, '05-night.png'));

  await cdp.navigate(`${baseUrl}/?view=morning`);
  await cdp.eval(`document.querySelector('[data-step="1"]').click()`);
  await cdp.waitFor(`document.querySelector('#p1').value === 'Tomorrow Big Domino 1'`);

  // 7. Sunday Review + Markdown + JSON Backup/Restore round-trip
  await cdp.navigate(`${baseUrl}/?view=sunday`);
  await cdp.eval(`(() => {
    const cb = document.querySelector('#sun-hobby-done');
    cb.checked = true; cb.dispatchEvent(new Event('change'));
    const setVal = (sel, val) => { const el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('blur')); };
    setVal('#sun-hobby-note', 'Evening climb with friends');
    setVal('#meta-hyp', 'Two dominos prevent thrash');
    setVal('#meta-out', 'High focus all week');
    setVal('#meta-rule', 'Start morning capture at 08:00');
  })()`);
  await cdp.waitFor(`document.querySelector('#save-status').textContent.startsWith('Saved ')`);
  const mdPreview = await cdp.eval(`document.querySelector('#md-preview').textContent`);
  assert.match(mdPreview, /Weekly 3Fs Hobby: Done \(Evening climb with friends\)/);
  assert.match(mdPreview, /Finish Personal OS v1 \(x\)/);
  assert.match(mdPreview, /Rule Update Candidate:\*\* Start morning capture at 08:00/);
  const storageText = await cdp.eval(`document.querySelector('#storage-status').textContent`);
  assert.ok(['Persistent', 'Best-effort'].includes(storageText));
  if (captureDir) await cdp.screenshot(path.join(captureDir, '06-sunday.png'));

  // Export backup JSON via module, clear IndexedDB, then restore via UI dialog
  const backupJson = await cdp.eval(`(async () => {
    const db = await import('./js/db.js');
    return JSON.stringify(await db.exportBackup());
  })()`);
  await cdp.eval(`(async () => {
    const db = await import('./js/db.js');
    await db.importBackup({ daily_entries: [], weekly_entries: [], settings: [] });
  })()`);
  await cdp.navigate(`${baseUrl}/?view=morning`);
  assert.equal(await cdp.eval(`document.querySelector('#p1').value`), '');

  await cdp.navigate(`${baseUrl}/?view=sunday`);
  await cdp.eval(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(backupJson)}], 'backup.json', { type: 'application/json' }));
    const input = document.querySelector('#import-file-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await cdp.waitFor(`document.querySelector('#import-dialog').open`);
  await cdp.eval(`document.querySelector('#import-confirm').click()`);
  await cdp.waitFor(`!document.querySelector('#import-dialog').open`);
  await cdp.navigate(`${baseUrl}/?view=morning`);
  assert.equal(await cdp.eval(`document.querySelector('#p1').value`), 'Finish Personal OS v1');

  // 8. Offline Service Worker check with query string (?view=night)
  const swReady = await cdp.eval(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    return Boolean(reg && reg.active);
  })()`);
  assert.equal(swReady, true, 'Service worker must become active');
  // Reload once so SW controls the client, then go offline and navigate to ?view=night
  await cdp.navigate(`${baseUrl}/?view=morning`);
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  });
  await cdp.navigate(`${baseUrl}/?view=night`);
  assert.equal(await cdp.eval(`document.querySelector('.nav-btn[aria-current="page"]').dataset.view`), 'night');
  assert.equal(await cdp.eval(`document.querySelector('#night-dump').value`), 'Send status update tomorrow morning');

  // Restore online for subpath check
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
  });

  // 9. Subpath deployment check (/personal-os-pwa/?view=domino)
  await cdp.navigate(`http://127.0.0.1:${subpathPort}/personal-os-pwa/?view=domino`);
  assert.equal(await cdp.eval(`document.querySelector('.nav-btn[aria-current="page"]').dataset.view`), 'domino');

  assert.deepEqual(consoleErrors, [], `Console/page errors detected: ${consoleErrors.join('; ')}`);
  console.log('E2E PASSED: routing, tap targets, IndexedDB autosave, rules drawer, Never-Miss-Twice, Night->Tomorrow, Sunday Markdown, JSON backup round-trip, offline SW (?view=night), subpath deploy.');
} finally {
  if (cdp) {
    await cdp.send('Browser.close').catch(() => {});
    cdp.close();
  }
  await new Promise((resolve) => {
    if (chrome.exitCode !== null) return resolve();
    const t = setTimeout(() => { chrome.kill(); resolve(); }, 3000);
    chrome.once('exit', () => { clearTimeout(t); resolve(); });
  });
  server.close();
  subpathServer.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch { /* ignore transient Windows lock on temp dir */ }
}
