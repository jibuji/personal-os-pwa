import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyDaily,
  formatLocalDate,
  generateSundayMarkdown,
  getIsoWeekDates,
  getIsoWeekId,
  getNeverMissTwiceWarnings,
  parseView,
  shiftDate,
  shiftIsoWeek,
  validateBackupPayload,
} from '../js/state.js';

test('parseView handles all valid views and falls back to morning', () => {
  for (const v of ['morning', 'domino', 'scorecard', 'night', 'sunday']) {
    assert.equal(parseView(`?view=${v}`), v);
  }
  assert.equal(parseView(''), 'morning');
  assert.equal(parseView('?view=invalid'), 'morning');
  assert.equal(parseView('?foo=1&view=night&bar=2'), 'night');
});

test('local date helpers avoid UTC rollover and handle boundaries', () => {
  const lateEvening = new Date(2026, 11, 5, 23, 55, 0);
  assert.equal(formatLocalDate(lateEvening), '2026-12-05');
  assert.equal(shiftDate('2024-02-28', 1), '2024-02-29');
  assert.equal(shiftDate('2024-02-29', 1), '2024-03-01');
  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDate('2027-01-01', -1), '2026-12-31');
});

test('ISO week helpers calculate Monday-Sunday weeks accurately', () => {
  assert.equal(getIsoWeekId('2026-12-05'), '2026-W49');
  const dates = getIsoWeekDates('2026-W49');
  assert.deepEqual(dates, [
    '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
    '2026-12-04', '2026-12-05', '2026-12-06',
  ]);
  assert.equal(getIsoWeekId('2021-01-01'), '2020-W53');
  assert.equal(shiftIsoWeek('2026-W49', -1), '2026-W48');
  assert.equal(shiftIsoWeek('2026-W49', 1), '2026-W50');
});

test('getNeverMissTwiceWarnings obeys all spec rules', () => {
  const today = createEmptyDaily('2026-12-05');
  const yesterday = createEmptyDaily('2026-12-04');
  yesterday.habits.dailySweat = true;

  assert.deepEqual(
    getNeverMissTwiceWarnings({ viewDate: '2026-12-05', todayDate: '2026-12-05', todayEntry: today, yesterdayEntry: null }),
    {}
  );
  assert.deepEqual(
    getNeverMissTwiceWarnings({ viewDate: '2026-12-04', todayDate: '2026-12-05', todayEntry: today, yesterdayEntry: yesterday }),
    {}
  );
  assert.deepEqual(
    getNeverMissTwiceWarnings({ viewDate: '2026-12-05', todayDate: '2026-12-05', todayEntry: today, yesterdayEntry: yesterday }),
    { bedtimeOnTime: true, inputFast60m: true, bigDominoDone: true }
  );

  today.habits.bedtimeOnTime = true;
  assert.deepEqual(
    getNeverMissTwiceWarnings({ viewDate: '2026-12-05', todayDate: '2026-12-05', todayEntry: today, yesterdayEntry: yesterday }),
    { inputFast60m: true, bigDominoDone: true }
  );
});

test('generateSundayMarkdown matches SPEC.md format exactly', () => {
  const mon = createEmptyDaily('2026-11-30');
  mon.priority1 = 'Ship v1 PWA';
  mon.priority1Done = true;
  mon.priority2 = 'Write E2E tests';
  mon.nightLoopDump = 'Verify Android tap targets';
  mon.habits.bedtimeOnTime = true;
  mon.habits.dailySweat = true;

  const md = generateSundayMarkdown(
    '2026-W49',
    { '2026-11-30': mon },
    {
      weekId: '2026-W49',
      hobby3FsDone: true,
      hobbyNote: 'Friday pickup basketball',
      hypothesis: '2-priority cap cuts context switching',
      outcome: 'Finished P1 on 5 days; evenings calmer',
      ruleUpdate: 'Phone on charger outside bedroom at 22:30',
    }
  );

  assert.match(md, /^## Week 2026-W49 \(2026-11-30 to 2026-12-06\) — Personal OS Review/m);
  assert.match(md, /^- Bedtime on time: 1\/7$/m);
  assert.match(md, /^- 60-min Input Fast: 0\/7$/m);
  assert.match(md, /^- Daily Sweat: 1\/7$/m);
  assert.match(md, /^- Big Domino Done: 0\/7$/m);
  assert.match(md, /^- Weekly 3Fs Hobby: Done \(Friday pickup basketball\)$/m);
  assert.match(md, /^- 2026-11-30: P1: Ship v1 PWA \(x\) \| P2: Write E2E tests \( \) \| Night Loop: Verify Android tap targets$/m);
  assert.match(md, /^- \*\*Hypothesis & Mental Model Used:\*\* 2-priority cap cuts context switching$/m);
  assert.match(md, /^- \*\*Actual Execution Outcome:\*\* Finished P1 on 5 days; evenings calmer$/m);
  assert.match(md, /^- \*\*Rule Update Candidate:\*\* Phone on charger outside bedroom at 22:30$/m);
});

test('validateBackupPayload validates and normalizes schema boundaries', () => {
  assert.equal(validateBackupPayload(null).ok, false);
  assert.equal(validateBackupPayload({}).ok, false);
  assert.equal(validateBackupPayload({ daily_entries: [{ date: 'bad' }], weekly_entries: [], settings: [] }).ok, false);
  assert.equal(validateBackupPayload({ daily_entries: [], weekly_entries: [{ weekId: '2026-99' }], settings: [] }).ok, false);
  assert.equal(validateBackupPayload({ daily_entries: [], weekly_entries: [], settings: [{}] }).ok, false);

  const ok = validateBackupPayload({
    daily_entries: [{ date: '2026-12-05', priority1: 'Focus', habits: { dailySweat: true } }],
    weekly_entries: [{ weekId: '2026-W49', hobby3FsDone: true }],
    settings: [{ key: 'rules', notToDo: ['No feeds'], dryDefaults: ['Walk'] }],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.daily_entries[0].gratitudes.length, 3);
  assert.equal(ok.data.daily_entries[0].habits.dailySweat, true);
  assert.equal(ok.data.daily_entries[0].habits.bedtimeOnTime, false);
  assert.deepEqual(ok.data.settings[0].notToDo, ['No feeds']);
});
