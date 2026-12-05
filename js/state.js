export const VIEWS = ['morning', 'domino', 'scorecard', 'night', 'sunday'];

export const HABITS = [
  { key: 'bedtimeOnTime', label: 'Bedtime on time', short: 'Bedtime' },
  { key: 'inputFast60m', label: '60-min Input Fast', short: 'Input Fast' },
  { key: 'dailySweat', label: 'Daily Sweat', short: 'Sweat' },
  { key: 'bigDominoDone', label: 'Big Domino Done', short: 'Domino' },
];

export const DEFAULT_RULES = {
  key: 'rules',
  notToDo: [
    'No phone or feeds during the first 60 minutes after waking',
    'No starting a 3rd priority before Big Domino #1 and #2 finish',
    'No screens in bed past target bedtime',
  ],
  dryDefaults: [
    'Complete Morning 1-2-3 capture before checking messages',
    'When stuck, start a 10-minute timer on Big Domino #1',
    'Dump open loops at night instead of holding them in working memory',
  ],
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad2 = (n) => String(n).padStart(2, '0');
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (s) => str(s).trim().replace(/\s+/g, ' ');

export const parseView = (search = '') => {
  const v = new URLSearchParams(search).get('view');
  return VIEWS.includes(v) ? v : 'morning';
};

export const formatLocalDate = (d = new Date()) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function parseLocalDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function shiftDate(ymd, deltaDays) {
  const dt = parseLocalDate(ymd);
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDate(dt);
}

export const formatDisplayDate = (ymd) =>
  parseLocalDate(ymd).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function getIsoWeekId(ymd) {
  const dt = parseLocalDate(ymd);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7) + 3);
  const isoYear = dt.getFullYear();
  const jan4 = new Date(isoYear, 0, 4, 12, 0, 0, 0);
  const week1Mon = new Date(isoYear, 0, 4 - ((jan4.getDay() + 6) % 7), 12, 0, 0, 0);
  return `${isoYear}-W${pad2(1 + Math.round((dt - week1Mon) / 604800000))}`;
}

export function getIsoWeekDates(weekId) {
  const [year, week] = weekId.split('-W').map(Number);
  const jan4 = new Date(year, 0, 4, 12, 0, 0, 0);
  const monday = new Date(year, 0, 4 - ((jan4.getDay() + 6) % 7) + (week - 1) * 7, 12, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return formatLocalDate(d);
  });
}

export const shiftIsoWeek = (weekId, deltaWeeks) => getIsoWeekId(shiftDate(getIsoWeekDates(weekId)[0], deltaWeeks * 7));
export const getDayLabel = (index) => DAY_NAMES[index] || '';

export const createEmptyDaily = (date) => ({
  date, morningDump: '', priority1: '', priority1Done: false, priority2: '', priority2Done: false,
  gratitudes: ['', '', ''], nightLoopDump: '',
  habits: { bedtimeOnTime: false, inputFast60m: false, dailySweat: false, bigDominoDone: false },
  updatedAt: 0,
});

export function normalizeDaily(raw, date) {
  const base = createEmptyDaily(date || raw?.date || formatLocalDate());
  if (!raw || typeof raw !== 'object') return base;
  const g = Array.isArray(raw.gratitudes) ? raw.gratitudes : [];
  const h = raw.habits && typeof raw.habits === 'object' ? raw.habits : {};
  return {
    date: typeof raw.date === 'string' && DATE_RE.test(raw.date) ? raw.date : base.date,
    morningDump: str(raw.morningDump),
    priority1: str(raw.priority1), priority1Done: Boolean(raw.priority1Done),
    priority2: str(raw.priority2), priority2Done: Boolean(raw.priority2Done),
    gratitudes: [0, 1, 2].map((i) => str(g[i])),
    nightLoopDump: str(raw.nightLoopDump),
    habits: {
      bedtimeOnTime: Boolean(h.bedtimeOnTime), inputFast60m: Boolean(h.inputFast60m),
      dailySweat: Boolean(h.dailySweat), bigDominoDone: Boolean(h.bigDominoDone),
    },
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

export const createEmptyWeekly = (weekId) => ({
  weekId, hobby3FsDone: false, hobbyNote: '', hypothesis: '', outcome: '', ruleUpdate: '',
});

export function normalizeWeekly(raw, weekId) {
  const base = createEmptyWeekly(weekId || raw?.weekId || getIsoWeekId(formatLocalDate()));
  if (!raw || typeof raw !== 'object') return base;
  return {
    weekId: typeof raw.weekId === 'string' && WEEK_RE.test(raw.weekId) ? raw.weekId : base.weekId,
    hobby3FsDone: Boolean(raw.hobby3FsDone),
    hobbyNote: str(raw.hobbyNote), hypothesis: str(raw.hypothesis),
    outcome: str(raw.outcome), ruleUpdate: str(raw.ruleUpdate),
  };
}

export function normalizeRules(raw) {
  if (!raw || typeof raw !== 'object') {
    return { key: 'rules', notToDo: [...DEFAULT_RULES.notToDo], dryDefaults: [...DEFAULT_RULES.dryDefaults] };
  }
  const clean = (arr, fb) => (Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [...fb]);
  return { key: 'rules', notToDo: clean(raw.notToDo, DEFAULT_RULES.notToDo), dryDefaults: clean(raw.dryDefaults, DEFAULT_RULES.dryDefaults) };
}

export function getNeverMissTwiceWarnings({ viewDate, todayDate, todayEntry, yesterdayEntry }) {
  const warnings = {};
  if (viewDate !== todayDate || !yesterdayEntry) return warnings;
  for (const { key } of HABITS) {
    if (yesterdayEntry.habits?.[key] !== true && todayEntry?.habits?.[key] !== true) warnings[key] = true;
  }
  return warnings;
}

export function summarizeWeek(weekId, dailyByDate, weeklyRaw) {
  const dates = getIsoWeekDates(weekId);
  const weekly = normalizeWeekly(weeklyRaw, weekId);
  const counts = {};
  for (const { key } of HABITS) {
    counts[key] = dates.reduce((n, d) => n + (dailyByDate[d]?.habits?.[key] === true ? 1 : 0), 0);
  }
  return { dates, counts, weekly };
}

export function generateSundayMarkdown(weekId, dailyByDate, weeklyRaw) {
  const { dates, counts, weekly } = summarizeWeek(weekId, dailyByDate, weeklyRaw);
  const dayLines = dates.map((d) => {
    const e = dailyByDate[d];
    if (!e) return null;
    const p1 = oneLine(e.priority1), p2 = oneLine(e.priority2), loop = oneLine(e.nightLoopDump);
    if (!p1 && !p2 && !loop) return null;
    return `- ${d}: P1: ${p1 || '—'} (${e.priority1Done ? 'x' : ' '}) | P2: ${p2 || '—'} (${e.priority2Done ? 'x' : ' '}) | Night Loop: ${loop || '—'}`;
  }).filter(Boolean);
  if (!dayLines.length) dayLines.push('- No daily priorities or open loops logged this week.');

  return [
    `## Week ${weekId} (${dates[0]} to ${dates[6]}) — Personal OS Review`,
    '', '### Scorecard Summary',
    `- Bedtime on time: ${counts.bedtimeOnTime}/7`,
    `- 60-min Input Fast: ${counts.inputFast60m}/7`,
    `- Daily Sweat: ${counts.dailySweat}/7`,
    `- Big Domino Done: ${counts.bigDominoDone}/7`,
    `- Weekly 3Fs Hobby: ${weekly.hobby3FsDone ? 'Done' : 'Missed'} (${oneLine(weekly.hobbyNote)})`,
    '', '### Key Daily Priorities & Open Loops', ...dayLines,
    '', '### Metacognition Log',
    `- **Hypothesis & Mental Model Used:** ${oneLine(weekly.hypothesis)}`,
    `- **Actual Execution Outcome:** ${oneLine(weekly.outcome)}`,
    `- **Rule Update Candidate:** ${oneLine(weekly.ruleUpdate)}`, '',
  ].join('\n');
}

export function validateBackupPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Backup root must be a JSON object.' };
  const { daily_entries, weekly_entries, settings } = raw;
  if (!Array.isArray(daily_entries) || !Array.isArray(weekly_entries) || !Array.isArray(settings)) {
    return { ok: false, error: 'Backup must include daily_entries, weekly_entries, and settings arrays.' };
  }
  const normalizedDaily = [], normalizedWeekly = [], normalizedSettings = [];
  for (const item of daily_entries) {
    if (!item || typeof item !== 'object' || typeof item.date !== 'string' || !DATE_RE.test(item.date)) {
      return { ok: false, error: 'Invalid daily_entries record: missing YYYY-MM-DD date.' };
    }
    normalizedDaily.push(normalizeDaily(item, item.date));
  }
  for (const item of weekly_entries) {
    if (!item || typeof item !== 'object' || typeof item.weekId !== 'string' || !WEEK_RE.test(item.weekId)) {
      return { ok: false, error: 'Invalid weekly_entries record: missing YYYY-Www weekId.' };
    }
    normalizedWeekly.push(normalizeWeekly(item, item.weekId));
  }
  for (const item of settings) {
    if (!item || typeof item !== 'object' || typeof item.key !== 'string' || !item.key.trim()) {
      return { ok: false, error: 'Invalid settings record: missing key.' };
    }
    normalizedSettings.push(item.key === 'rules' ? normalizeRules(item) : item);
  }
  return { ok: true, data: { daily_entries: normalizedDaily, weekly_entries: normalizedWeekly, settings: normalizedSettings } };
}
