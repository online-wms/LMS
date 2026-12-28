import { Capacitor, registerPlugin } from '@capacitor/core';

const DB_NAME = 'staffing-evaluation-db';
const STORE = 'state';
const KEY = 'app-state';
const LOCAL_KEY = `${DB_NAME}:${KEY}`;
const NativeStorage = registerPlugin('StaffingStorage');

export const blankState = () => ({
  version: 4,
  planningDays: [],
  actualDays: [],
  attendance: [],
  employees: [],
  weeklyStaff: [],
  incidents: [],
  overrides: {},
  imports: { planning: null, weeklyStaff: null, timesheets: { CAL01: null, VAN01: null, VAN02: null } },
  settings: { selectedSite: 'CAL01', selectedRange: '28', selectedShift: 'All', selectedAgency: 'All', theme: 'dark' }
});

function parseState(raw) {
  if (!raw) return null;
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Saved local data has an invalid format.');
  return value;
}

const desktopStorage = () => globalThis.staffingDesktop;

async function nativeLoad() {
  const desktop = desktopStorage();
  if (desktop) return parseState(await desktop.load());
  if (Capacitor.isNativePlatform()) {
    const result = await NativeStorage.load();
    return parseState(result?.raw);
  }
  return null;
}

async function nativeSave(state) {
  const raw = JSON.stringify(state);
  const desktop = desktopStorage();
  if (desktop) return desktop.save(raw);
  if (Capacitor.isNativePlatform()) return NativeStorage.save({ raw });
  return null;
}

async function nativeClear() {
  const desktop = desktopStorage();
  if (desktop) return desktop.clear();
  if (Capacitor.isNativePlatform()) return NativeStorage.clear();
  return null;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadBrowserState() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (error) {
    console.warn('IndexedDB unavailable; checking browser local storage.', error);
    return parseState(localStorage.getItem(LOCAL_KEY));
  }
}

async function saveBrowserState(state) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(state, KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    console.warn('IndexedDB unavailable; using browser local storage.', error);
    localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
  }
}

export async function loadState() {
  const installedShell = Boolean(desktopStorage()) || Capacitor.isNativePlatform();
  if (installedShell) {
    const saved = await nativeLoad();
    if (saved) return { ...blankState(), ...saved };

    // Migrate versions that stored installed-app data only in WebView storage.
    const legacy = await loadBrowserState();
    if (legacy) {
      await nativeSave(legacy);
      return { ...blankState(), ...legacy };
    }
    return blankState();
  }
  return { ...blankState(), ...(await loadBrowserState() || {}) };
}

export async function saveState(state) {
  if (desktopStorage() || Capacitor.isNativePlatform()) {
    await nativeSave(state);
    return;
  }
  await saveBrowserState(state);
}

export async function clearState() {
  if (desktopStorage() || Capacitor.isNativePlatform()) await nativeClear();
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) { console.warn('IndexedDB unavailable while clearing state.', error); }
  try { localStorage.removeItem(LOCAL_KEY); } catch {}
}
