import { normalizeRules } from './state.js';

const DB_NAME = 'personal_os_db';
const DB_VERSION = 1;
const STORES = ['daily_entries', 'weekly_entries', 'settings'];
let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('daily_entries')) db.createObjectStore('daily_entries', { keyPath: 'date' });
      if (!db.objectStoreNames.contains('weekly_entries')) db.createObjectStore('weekly_entries', { keyPath: 'weekId' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const txReq = (storeName, mode, op) => openDb().then((db) => new Promise((resolve, reject) => {
  const req = op(db.transaction(storeName, mode).objectStore(storeName));
  req.onsuccess = () => resolve(req.result ?? null);
  req.onerror = () => reject(req.error);
}));

export const getDaily = (date) => txReq('daily_entries', 'readonly', (s) => s.get(date));
export const putDaily = (entry) => {
  const record = { ...entry, updatedAt: Date.now() };
  return txReq('daily_entries', 'readwrite', (s) => s.put(record)).then(() => record);
};

export async function getDailyMap(dates) {
  const records = await Promise.all(dates.map(getDaily));
  const map = {};
  dates.forEach((d, i) => { if (records[i]) map[d] = records[i]; });
  return map;
}

export const getWeekly = (weekId) => txReq('weekly_entries', 'readonly', (s) => s.get(weekId));
export const putWeekly = (entry) => txReq('weekly_entries', 'readwrite', (s) => s.put(entry)).then(() => entry);

export async function getRules() {
  const existing = await txReq('settings', 'readonly', (s) => s.get('rules'));
  if (existing) return normalizeRules(existing);
  const starter = normalizeRules(null);
  await putRules(starter);
  return starter;
}

export const putRules = (rules) => {
  const record = normalizeRules(rules);
  return txReq('settings', 'readwrite', (s) => s.put(record)).then(() => record);
};

export async function initStoragePersistence() {
  if (!navigator.storage) return 'Best-effort';
  try {
    if (typeof navigator.storage.persisted === 'function' && await navigator.storage.persisted()) return 'Persistent';
    if (typeof navigator.storage.persist === 'function') return (await navigator.storage.persist()) ? 'Persistent' : 'Best-effort';
  } catch { /* fallback below */ }
  return 'Best-effort';
}

export async function exportBackup() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readonly');
    const out = { version: DB_VERSION, exportedAt: new Date().toISOString() };
    for (const name of STORES) {
      tx.objectStore(name).getAll().onsuccess = (ev) => { out[name] = ev.target.result || []; };
    }
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
}

export async function importBackup(data) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const name of STORES) {
      const store = tx.objectStore(name);
      store.clear();
      for (const item of data[name]) store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Import transaction aborted'));
  });
}
