import {
  HABITS, formatDisplayDate, formatLocalDate, generateSundayMarkdown, getDayLabel, getIsoWeekId,
  getNeverMissTwiceWarnings, normalizeDaily, normalizeWeekly, parseView, shiftDate, shiftIsoWeek,
  summarizeWeek, validateBackupPayload,
} from './state.js';
import {
  exportBackup, getDaily, getDailyMap, getRules, getWeekly, importBackup,
  initStoragePersistence, putDaily, putRules, putWeekly,
} from './db.js';

const $ = (id) => document.getElementById(id);
const viewEl = $('app-view');
const saveStatusEl = $('save-status');
const openRulesBtn = $('open-rules-btn');
const toggleRulesEditBtn = $('toggle-rules-edit');
const rulesDrawer = $('rules-drawer');
const drawerBackdrop = $('drawer-backdrop');
const rulesBody = $('rules-body');
const importDialog = $('import-dialog');
const importSummary = $('import-summary');
const toastEl = $('toast');
const navBtns = [...document.querySelectorAll('.nav-btn')];

const app = {
  view: parseView(window.location.search),
  selectedDate: formatLocalDate(),
  selectedWeek: getIsoWeekId(formatLocalDate()),
  storageStatus: 'Best-effort',
  rules: { key: 'rules', notToDo: [], dryDefaults: [] },
  rulesEditing: false, pendingImport: null,
  saveTimer: null, pendingSave: null, pendingKey: null, toastTimer: null,
};

const today = () => formatLocalDate();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showToast(msg) {
  clearTimeout(app.toastTimer);
  toastEl.textContent = msg;
  toastEl.hidden = false;
  app.toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

function setSavedStamp(label) {
  saveStatusEl.textContent = label || `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

async function flushSave() {
  if (!app.pendingSave) return;
  clearTimeout(app.saveTimer);
  const fn = app.pendingSave;
  app.saveTimer = app.pendingSave = app.pendingKey = null;
  await fn();
  setSavedStamp();
}

function scheduleSave(key, fn) {
  if (app.pendingSave && app.pendingKey !== key) void flushSave();
  clearTimeout(app.saveTimer);
  app.pendingKey = key;
  app.pendingSave = fn;
  saveStatusEl.textContent = 'Saving...';
  app.saveTimer = setTimeout(() => { void flushSave(); }, 300);
}

async function saveNow(fn) {
  await flushSave();
  await fn();
  setSavedStamp();
}

function bindText(el, key, onChange, saveFn) {
  el.addEventListener('input', () => { onChange(el.value); scheduleSave(key, saveFn); });
  el.addEventListener('blur', () => { void flushSave(); });
}

const fieldHtml = (id, label, value, { rows = 2, cls = '', hint = 'next', ph = '' } = {}) => `
  <div class="field"><label for="${id}">${label}</label>
  <textarea id="${id}" class="${cls}" rows="${rows}" enterkeyhint="${hint}" placeholder="${esc(ph)}">${esc(value)}</textarea></div>`;

function switcherHtml({ label, title, sub, jumpText, isCurrent, stepAttr, jumpAttr }) {
  return `<section class="date-bar" aria-label="${label}">
    <button class="btn-ghost tap" type="button" ${stepAttr}="-1" aria-label="Previous">&larr;</button>
    <div class="date-label"><strong>${esc(title)}</strong><span>${esc(sub)}</span></div>
    <button class="btn-ghost tap" type="button" ${stepAttr}="1" aria-label="Next">&rarr;</button>
    <button class="btn-ghost tap" type="button" ${jumpAttr} ${isCurrent ? 'disabled' : ''}>${jumpText}</button>
  </section>`;
}

function dateBarHtml(dateStr) {
  const isToday = dateStr === today();
  return switcherHtml({
    label: 'Date Switcher', title: `${formatDisplayDate(dateStr)}${isToday ? ' (Today)' : ''}`,
    sub: dateStr, jumpText: 'Today', isCurrent: isToday, stepAttr: 'data-step', jumpAttr: 'data-jump-today',
  });
}

function bindDateBar() {
  viewEl.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', async () => {
    await flushSave();
    app.selectedDate = shiftDate(app.selectedDate, Number(b.dataset.step));
    await renderView();
  }));
  viewEl.querySelector('[data-jump-today]')?.addEventListener('click', async () => {
    await flushSave();
    app.selectedDate = today();
    await renderView();
  });
}

function dominoHtml(entry, withCheck = true) {
  return [1, 2].map((n) => {
    const done = entry[`priority${n}Done`];
    const left = withCheck
      ? `<label class="check-wrap" aria-label="Mark Big Domino #${n} complete"><input type="checkbox" data-p-done="${n}" ${done ? 'checked' : ''}></label>`
      : `<span class="check-wrap muted">#${n}</span>`;
    return `<div class="domino-row domino-${n}">${left}${fieldHtml(`p${n}`, `Big Domino #${n}`, entry[`priority${n}`], {
      cls: done && withCheck ? 'done-text' : '', hint: n === 1 ? 'next' : 'done', ph: `Single high-leverage outcome #${n}`,
    })}</div>`;
  }).join('');
}

function bindDomino(entry, saveKey) {
  [1, 2].forEach((n) => {
    const ta = viewEl.querySelector(`#p${n}`), cb = viewEl.querySelector(`[data-p-done="${n}"]`);
    if (ta) bindText(ta, saveKey, (v) => { entry[`priority${n}`] = v; }, () => putDaily(entry));
    if (cb) cb.addEventListener('change', () => {
      entry[`priority${n}Done`] = cb.checked;
      ta?.classList.toggle('done-text', cb.checked);
      void saveNow(() => putDaily(entry));
    });
  });
}

async function renderMorning() {
  const date = app.selectedDate, saveKey = `daily:${date}`;
  const entry = normalizeDaily(await getDaily(date), date);
  const phs = ['Something you appreciate today', 'Another moment or person', 'One ordinary/mundane thing'];

  viewEl.innerHTML = `${dateBarHtml(date)}
    <section class="card"><h2>Today's Big Dominoes (Max 2)</h2>${dominoHtml(entry, true)}</section>
    <section class="card"><h2>Morning 1-2-3 Capture</h2>
      ${fieldHtml('morning-dump', 'Unfiltered Brain Dump', entry.morningDump, { rows: 4, cls: 'dump', hint: 'enter', ph: 'Clear your head here...' })}
      ${[0, 1, 2].map((i) => fieldHtml(`grat-${i}`, `Gratitude #${i + 1}`, entry.gratitudes[i], { hint: i < 2 ? 'next' : 'done', ph: phs[i] })).join('')}
    </section>`;

  bindDateBar();
  bindDomino(entry, saveKey);
  bindText(viewEl.querySelector('#morning-dump'), saveKey, (v) => { entry.morningDump = v; }, () => putDaily(entry));
  [0, 1, 2].forEach((i) => bindText(viewEl.querySelector(`#grat-${i}`), saveKey, (v) => { entry.gratitudes[i] = v; }, () => putDaily(entry)));
}

async function renderDomino() {
  const date = today(), entry = normalizeDaily(await getDaily(date), date);
  viewEl.innerHTML = `<section class="card">
    <h2>Active Focus &middot; ${esc(formatDisplayDate(date))}</h2>
    <p class="muted">Protect these two outcomes. Everything else waits.</p>
    ${dominoHtml(entry, true)}
    <button id="domino-rules-btn" class="btn-secondary tap" type="button">Open Pinned Rules</button>
  </section>`;
  bindDomino(entry, `daily:${date}`);
  viewEl.querySelector('#domino-rules-btn').addEventListener('click', () => setDrawerOpen(true));
}

async function renderScorecard() {
  const date = app.selectedDate, isToday = date === today(), weekId = getIsoWeekId(date);
  const [rawToday, rawYesterday, rawWeekly] = await Promise.all([
    getDaily(date), isToday ? getDaily(shiftDate(date, -1)) : Promise.resolve(null), getWeekly(weekId),
  ]);
  const entry = normalizeDaily(rawToday, date), weekly = normalizeWeekly(rawWeekly, weekId);
  const warnings = getNeverMissTwiceWarnings({ viewDate: date, todayDate: today(), todayEntry: entry, yesterdayEntry: rawYesterday });

  viewEl.innerHTML = `${dateBarHtml(date)}
    <section class="card"><h2>Daily Habit Scorecard</h2><div class="habit-list">
      ${HABITS.map((h) => `<label class="habit-row">
        <input type="checkbox" data-habit="${h.key}" ${entry.habits[h.key] ? 'checked' : ''}>
        <span class="habit-meta"><span class="habit-name">${esc(h.label)}</span>
        <span class="nmt-badge" data-warn="${h.key}" ${warnings[h.key] ? '' : 'hidden'}>Missed yesterday — don't miss twice</span></span>
      </label>`).join('')}
    </div></section>
    <section class="card"><h2>Weekly 3Fs Hobby (${esc(weekId)})</h2>
      <label class="habit-row"><input type="checkbox" id="hobby-done" ${weekly.hobby3FsDone ? 'checked' : ''}>
      <span class="habit-meta"><span class="habit-name">Fun, Frequent, with Friends</span></span></label>
      ${fieldHtml('hobby-note', 'Hobby Note', weekly.hobbyNote, { hint: 'done', ph: 'What did you do this week?' })}
    </section>`;

  bindDateBar();
  viewEl.querySelectorAll('[data-habit]').forEach((cb) => cb.addEventListener('change', () => {
    const k = cb.dataset.habit;
    entry.habits[k] = cb.checked;
    const nextW = getNeverMissTwiceWarnings({ viewDate: date, todayDate: today(), todayEntry: entry, yesterdayEntry: rawYesterday });
    const badge = viewEl.querySelector(`[data-warn="${k}"]`);
    if (badge) badge.hidden = !nextW[k];
    void saveNow(() => putDaily(entry));
  }));
  viewEl.querySelector('#hobby-done').addEventListener('change', (ev) => {
    weekly.hobby3FsDone = ev.target.checked;
    void saveNow(() => putWeekly(weekly));
  });
  bindText(viewEl.querySelector('#hobby-note'), `weekly:${weekId}`, (v) => { weekly.hobbyNote = v; }, () => putWeekly(weekly));
}

async function renderNight() {
  const date = app.selectedDate, tomorrow = shiftDate(date, 1);
  const [rawToday, rawTomorrow] = await Promise.all([getDaily(date), getDaily(tomorrow)]);
  const entry = normalizeDaily(rawToday, date), nextEntry = normalizeDaily(rawTomorrow, tomorrow);

  viewEl.innerHTML = `${dateBarHtml(date)}
    <section class="card"><h2>Night Open-Loop Dump</h2>
      ${fieldHtml('night-dump', 'Capture loose threads so your brain can shut down', entry.nightLoopDump, { rows: 4, cls: 'dump', hint: 'enter', ph: 'Unfinished tasks, ideas, reminders...' })}
    </section>
    <section class="card"><h2>Tomorrow's 2 Priorities (${esc(tomorrow)})</h2>${dominoHtml(nextEntry, false)}</section>`;

  bindDateBar();
  bindText(viewEl.querySelector('#night-dump'), `daily:${date}`, (v) => { entry.nightLoopDump = v; }, () => putDaily(entry));
  bindDomino(nextEntry, `daily:${tomorrow}`);
}

async function renderSunday() {
  const weekId = app.selectedWeek, isCurrentWeek = weekId === getIsoWeekId(today());
  const { dates } = summarizeWeek(weekId, {}, null);
  const [dailyMap, rawWeekly] = await Promise.all([getDailyMap(dates), getWeekly(weekId)]);
  const weekly = normalizeWeekly(rawWeekly, weekId);
  const { counts } = summarizeWeek(weekId, dailyMap, weekly);
  const saveKey = `weekly:${weekId}`, isPersistent = app.storageStatus === 'Persistent';

  viewEl.innerHTML = `${switcherHtml({
    label: 'Week Switcher', title: `Week ${weekId}`, sub: `${dates[0]} to ${dates[6]}`,
    jumpText: 'This Week', isCurrent: isCurrentWeek, stepAttr: 'data-week-step', jumpAttr: 'data-jump-week',
  })}
    <section class="card"><h2>7-Day Scorecard Matrix</h2>
      <div class="matrix-wrap"><table class="matrix">
        <thead><tr><th>Habit</th>${dates.map((_, i) => `<th>${getDayLabel(i)}</th>`).join('')}<th>Total</th></tr></thead>
        <tbody>${HABITS.map((h) => `<tr><td>${esc(h.short)}</td>${dates.map((d) => {
          const ok = dailyMap[d]?.habits?.[h.key] === true;
          return `<td class="${ok ? 'cell-hit' : 'cell-miss'}">${ok ? '✓' : '·'}</td>`;
        }).join('')}<td><strong>${counts[h.key]}/7</strong></td></tr>`).join('')}</tbody>
      </table></div>
      <label class="habit-row"><input type="checkbox" id="sun-hobby-done" ${weekly.hobby3FsDone ? 'checked' : ''}>
        <span class="habit-meta"><span class="habit-name">Weekly 3Fs Hobby: <span id="sun-hobby-state">${weekly.hobby3FsDone ? 'Done' : 'Missed'}</span></span></span></label>
      ${fieldHtml('sun-hobby-note', '3Fs Hobby Note', weekly.hobbyNote, { hint: 'next', ph: 'Fun, Frequent, with Friends note' })}
    </section>
    <section class="card"><h2>Metacognition Log</h2>
      ${fieldHtml('meta-hyp', 'Hypothesis &amp; Mental Model Used', weekly.hypothesis, { ph: 'What mental model did you test this week?' })}
      ${fieldHtml('meta-out', 'Actual Execution Outcome', weekly.outcome, { rows: 3, ph: 'What worked, what broke, hours/friction?' })}
      ${fieldHtml('meta-rule', 'Rule Update Candidate', weekly.ruleUpdate, { hint: 'done', ph: '1 concrete rule update for Personal OS' })}
    </section>
    <section class="card"><h2>Export Review Markdown</h2>
      <pre id="md-preview" class="md-preview"></pre>
      <div class="btn-row">
        <button id="copy-md-btn" class="btn-primary tap" type="button">Copy Markdown</button>
        <button id="dl-md-btn" class="btn-secondary tap" type="button">Download .md</button>
      </div>
    </section>
    <section class="card"><h2>Backup &amp; Storage</h2>
      <p class="muted">Storage status: <span id="storage-status" class="status-pill ${isPersistent ? '' : 'best-effort'}">${esc(app.storageStatus)}</span></p>
      <div class="btn-row">
        <button id="export-json-btn" class="btn-secondary tap" type="button">Export Full JSON Backup</button>
        <button id="import-json-btn" class="btn-ghost tap" type="button">Import JSON Backup</button>
        <input id="import-file-input" class="sr-only" type="file" accept="application/json,.json">
      </div>
    </section>`;

  const previewEl = viewEl.querySelector('#md-preview');
  const syncMd = () => { previewEl.textContent = generateSundayMarkdown(weekId, dailyMap, weekly); };
  syncMd();

  viewEl.querySelectorAll('[data-week-step]').forEach((b) => b.addEventListener('click', async () => {
    await flushSave();
    app.selectedWeek = shiftIsoWeek(app.selectedWeek, Number(b.dataset.weekStep));
    await renderView();
  }));
  viewEl.querySelector('[data-jump-week]')?.addEventListener('click', async () => {
    await flushSave();
    app.selectedWeek = getIsoWeekId(today());
    await renderView();
  });
  viewEl.querySelector('#sun-hobby-done').addEventListener('change', (ev) => {
    weekly.hobby3FsDone = ev.target.checked;
    viewEl.querySelector('#sun-hobby-state').textContent = weekly.hobby3FsDone ? 'Done' : 'Missed';
    syncMd();
    void saveNow(() => putWeekly(weekly));
  });
  [['#sun-hobby-note', 'hobbyNote'], ['#meta-hyp', 'hypothesis'], ['#meta-out', 'outcome'], ['#meta-rule', 'ruleUpdate']]
    .forEach(([sel, prop]) => bindText(viewEl.querySelector(sel), saveKey, (v) => { weekly[prop] = v; syncMd(); }, () => putWeekly(weekly)));

  viewEl.querySelector('#copy-md-btn').addEventListener('click', async () => {
    await flushSave();
    try { await navigator.clipboard.writeText(generateSundayMarkdown(weekId, dailyMap, weekly)); showToast('Markdown copied to clipboard'); }
    catch { showToast('Clipboard blocked — use Download .md'); }
  });
  viewEl.querySelector('#dl-md-btn').addEventListener('click', async () => {
    await flushSave();
    downloadFile(`personal-os-${weekId}.md`, generateSundayMarkdown(weekId, dailyMap, weekly), 'text/markdown;charset=utf-8');
    showToast(`Downloaded personal-os-${weekId}.md`);
  });
  viewEl.querySelector('#export-json-btn').addEventListener('click', async () => {
    await flushSave();
    downloadFile(`personal-os-backup-${today()}.json`, JSON.stringify(await exportBackup(), null, 2), 'application/json');
    showToast('Exported JSON backup');
  });

  const fileInput = viewEl.querySelector('#import-file-input');
  viewEl.querySelector('#import-json-btn').addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const res = validateBackupPayload(JSON.parse(await file.text()));
      if (!res.ok) return showToast(`Invalid backup: ${res.error}`);
      app.pendingImport = res.data;
      importSummary.textContent = `Ready to restore ${res.data.daily_entries.length} daily entries, ${res.data.weekly_entries.length} weekly entries, and ${res.data.settings.length} settings.`;
      importDialog.showModal();
    } catch { showToast('Invalid JSON file'); }
  });
}

function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderRulesDrawer() {
  toggleRulesEditBtn.textContent = app.rulesEditing ? 'Done' : 'Edit';
  if (!app.rulesEditing) {
    const list = (items) => items.map((r) => `<li>${esc(r)}</li>`).join('') || '<li class="muted">No items yet.</li>';
    rulesBody.innerHTML = `<section><h3>Not-To-Do List</h3><ul class="rule-list">${list(app.rules.notToDo)}</ul></section>
      <section><h3>DRY Defaults</h3><ul class="rule-list">${list(app.rules.dryDefaults)}</ul></section>`;
    return;
  }
  rulesBody.innerHTML = `${fieldHtml('rules-nottodo', 'Not-To-Do List (one rule per line)', app.rules.notToDo.join('\n'), { rows: 6, cls: 'dump', hint: 'enter' })}
    ${fieldHtml('rules-dry', 'DRY Defaults (one rule per line)', app.rules.dryDefaults.join('\n'), { rows: 6, cls: 'dump', hint: 'enter' })}`;
  const lines = (v) => v.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  bindText(rulesBody.querySelector('#rules-nottodo'), 'settings:rules', (v) => { app.rules.notToDo = lines(v); }, () => putRules(app.rules));
  bindText(rulesBody.querySelector('#rules-dry'), 'settings:rules', (v) => { app.rules.dryDefaults = lines(v); }, () => putRules(app.rules));
}

function setDrawerOpen(open) {
  if (!open) { void flushSave(); app.rulesEditing = false; }
  rulesDrawer.hidden = drawerBackdrop.hidden = !open;
  openRulesBtn.setAttribute('aria-expanded', String(open));
  if (open) renderRulesDrawer();
}

const RENDERERS = { morning: renderMorning, domino: renderDomino, scorecard: renderScorecard, night: renderNight, sunday: renderSunday };

async function renderView() {
  navBtns.forEach((b) => b.setAttribute('aria-current', b.dataset.view === app.view ? 'page' : 'false'));
  await RENDERERS[app.view]();
}

async function navigate(nextView, pushUrl = true) {
  await flushSave();
  app.view = parseView(`?view=${nextView}`);
  if (pushUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set('view', app.view);
    history.replaceState(null, '', url);
  }
  await renderView();
}

navBtns.forEach((btn) => btn.addEventListener('click', () => { void navigate(btn.dataset.view); }));
openRulesBtn.addEventListener('click', () => setDrawerOpen(true));
$('close-rules-btn').addEventListener('click', () => setDrawerOpen(false));
drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));
toggleRulesEditBtn.addEventListener('click', async () => { await flushSave(); app.rulesEditing = !app.rulesEditing; renderRulesDrawer(); });
$('import-cancel').addEventListener('click', () => { app.pendingImport = null; importDialog.close(); });
$('import-confirm').addEventListener('click', async () => {
  if (!app.pendingImport) return;
  const payload = app.pendingImport;
  app.pendingImport = null;
  importDialog.close();
  await importBackup(payload);
  app.rules = await getRules();
  setSavedStamp();
  await renderView();
  showToast('Backup restored');
});

window.addEventListener('popstate', () => { void navigate(parseView(window.location.search), false); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushSave(); });

(async function init() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  const [status, rules] = await Promise.all([initStoragePersistence(), getRules()]);
  app.storageStatus = status;
  app.rules = rules;
  await renderView();
})();
