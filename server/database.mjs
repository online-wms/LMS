import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { checkLocked } from '../electron/shiftTime.mjs';

export const sites = ['CAL01', 'VAN01', 'VAN02'];
const arrayFields = ['planningDays', 'actualDays', 'attendance', 'employees', 'weeklyStaff', 'incidents'];
const objectFields = ['overrides', 'imports', 'clocks'];
const fields = [...arrayFields, ...objectFields];
const planKey = ({ site, date, shift }) => `${site}|${date}|${shift}`;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function passwordMatches(password, hash) {
  return timingSafeEqual(Buffer.from(hash), Buffer.from(passwordHash(password, hash.split(':')[0])));
}

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function updateDirectory(previous = {}, submitted = {}) {
  if (!record(submitted)) throw new RequestError(400, 'Invalid customer directory.');
  const directory = structuredClone(previous);
  const additions = [];
  for (const [site, entries] of Object.entries(submitted)) {
    if (!sites.includes(site) || !Array.isArray(entries)) throw new RequestError(400, 'Invalid customer site.');
    const list = directory[site] ??= [];
    const byCode = new Map(list);
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new RequestError(400, 'Invalid customer.');
      const [code, name] = entry;
      if (typeof code !== 'string' || code !== code.toUpperCase() || !/^[\p{L}\p{N}][\p{L}\p{N}._/-]{0,39}$/u.test(code)
        || typeof name !== 'string' || !name.trim() || name.length > 120) {
        throw new RequestError(400, 'Invalid customer code or name.');
      }
      if (byCode.has(code)) {
        if (byCode.get(code) !== name) throw new RequestError(409, 'Customer code already in use.');
        continue;
      }
      byCode.set(code, name);
      list.push([code, name]);
      additions.push({ site, code, name });
    }
  }
  return { directory, additions };
}

function cleanState(raw) {
  if (!record(raw)) throw new RequestError(400, 'Invalid LMS data.');
  const state = { version: 4 };
  for (const field of arrayFields) {
    const value = raw[field] ?? [];
    if (!Array.isArray(value) || !value.every(record)) throw new RequestError(400, `Invalid ${field}.`);
    state[field] = value;
  }
  for (const field of objectFields) {
    const value = raw[field] ?? {};
    if (!record(value)) throw new RequestError(400, `Invalid ${field}.`);
    state[field] = value;
  }
  const keys = new Set();
  for (const plan of state.planningDays) {
    if (!sites.includes(plan.site) || !/^\d{4}-\d{2}-\d{2}$/.test(plan.date)
      || !Number.isFinite(Date.parse(plan.date)) || typeof plan.shift !== 'string'
      || !plan.shift || plan.shift.includes('|') || keys.has(planKey(plan))) {
      throw new RequestError(400, 'Each shift plan needs a valid, unique site, date and shift.');
    }
    keys.add(planKey(plan));
  }
  for (const [key, value] of Object.entries(state.overrides)) {
    const [site, date, shift, extra] = key.split('|');
    const validFields = ['plannedHours', 'plannedStaff', 'actualHours', 'actualStaff'];
    const validAdjustment = ([field, amount]) => {
      if (field === 'siteNotes' || field === 'adminNotes') return typeof amount === 'string' && amount.length <= 10000;
      return validFields.includes(field) && Number.isFinite(amount) && amount >= 0;
    };
    if (!sites.includes(site) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !shift || extra !== undefined
      || !record(value) || !Object.entries(value).every(validAdjustment)) {
      throw new RequestError(400, 'Invalid daily adjustment.');
    }
  }
  return state;
}

function updateRetired(previous = {}, submitted = previous, agency = false) {
  if (!record(submitted)) throw new RequestError(400, 'Invalid removal list.');
  const changes = [];
  const retired = { ...previous };
  for (const [site, codes] of Object.entries(submitted)) {
    if (!sites.includes(site) || !Array.isArray(codes) ||
        !codes.every(code => typeof code === 'string' && (agency ? code.trim() && code.length <= 120 :
          /^[\p{L}\p{N}][\p{L}\p{N}._/-]{0,39}$/u.test(code)))) {
      throw new RequestError(400, agency ? 'Invalid agency removal.' : 'Invalid customer removal.');
    }
    const before = new Set(previous[site] || []);
    const after = new Set(codes);
    const field = agency ? 'name' : 'code';
    for (const code of after) if (!before.has(code)) changes.push({ site, [field]: code, action: 'removed' });
    for (const code of before) if (!after.has(code)) changes.push({ site, [field]: code, action: 'restored' });
    retired[site] = [...after];
  }
  return { retired, changes };
}

// Keep the directory independent of the weekly files and their numeric agency indexes.
function rememberAgencies(previous, state) {
  const directory = {};
  const additions = [];
  for (const site of sites) {
    const names = new Map();
    for (const source of [previous.learnedAgencies?.[site], previous.clocks?.[site]?.agencies, state.clocks?.[site]?.agencies]) {
      if (!source) continue;
      if (!Array.isArray(source)) throw new RequestError(400, 'Invalid agency list.');
      for (const value of source) {
        if (typeof value !== 'string') throw new RequestError(400, 'Invalid agency name.');
        const name = value.trim().replace(/\s+/g, ' ');
        const key = name.toLowerCase();
        if (!name || names.has(key)) continue;
        names.set(key, name);
        if (source === state.clocks?.[site]?.agencies) additions.push({ site, name });
      }
    }
    if (names.size) directory[site] = [...names.values()];
  }
  if (Object.keys(directory).length) state.learnedAgencies = directory;
  return additions;
}

function changesByKey(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const previous = before.get(key) ?? null;
    const current = after.get(key) ?? null;
    if (isDeepStrictEqual(previous, current)) return [];
    const [site, date, shift] = key.split('|');
    return [{ site, date, shift, before: previous, after: current }];
  });
}

export function openDatabase(directory, initialPassword) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, 'lms.sqlite'));
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password TEXT NOT NULL, role TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL, data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY, timestamp TEXT NOT NULL, username TEXT NOT NULL, event TEXT NOT NULL, details TEXT NOT NULL
    );
  `);

  function transaction(callback) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function audit(username, event, details = {}) {
    db.prepare('INSERT INTO audit(timestamp, username, event, details) VALUES (?, ?, ?, ?)')
      .run(new Date().toISOString(), username, event, JSON.stringify(details));
  }

  transaction(() => {
    if (!db.prepare('SELECT 1 FROM accounts WHERE role = ?').get('admin')) {
      if (!initialPassword || initialPassword.length < 6 || initialPassword.length > 256) {
        throw new Error('Set LMS_ADMIN_PASSWORD in the host secret settings before starting a new database.');
      }
      db.prepare('INSERT INTO accounts(username, password, role) VALUES (?, ?, ?)')
        .run('Admin', passwordHash(initialPassword), 'admin');
      audit('Admin', 'admin_initialized');
    }
    db.prepare('INSERT OR IGNORE INTO workspace VALUES (1, 0, ?)').run(JSON.stringify(cleanState({})));
  });

  function readState() {
    const { revision, data } = db.prepare('SELECT revision, data FROM workspace WHERE id=1').get();
    return { revision, state: JSON.parse(data) };
  }

  function saveState(user, revision, raw) {
    const state = cleanState(raw);
    return transaction(() => {
      const current = readState();
      if (current.revision !== revision) throw new RequestError(409, 'Someone else saved changes. Reload LMS before saving again.');
      const changed = fields.filter(field => !isDeepStrictEqual(current.state[field], state[field]));
      // Old clients and backups can omit the directory. Keep learned entries across plan deletions.
      const { directory, additions } = updateDirectory(current.state.learnedCustomers, raw.learnedCustomers);
      if (Object.keys(directory).length) state.learnedCustomers = directory;
      if (additions.length) changed.push('learnedCustomers');
      const { retired, changes: customerChanges } = updateRetired(current.state.retiredCustomers, raw.retiredCustomers);
      if (Object.keys(retired).length) state.retiredCustomers = retired;
      if (customerChanges.length) changed.push('retiredCustomers');
      const agencyAdditions = rememberAgencies(current.state, state);
      const { retired: retiredAgencies, changes: agencyChanges } = updateRetired(current.state.retiredAgencies, raw.retiredAgencies, true);
      if (Object.keys(retiredAgencies).length) state.retiredAgencies = retiredAgencies;
      if (agencyChanges.length) changed.push('retiredAgencies');
      if (!changed.length) return { revision };
      try {
        checkLocked(current.state.planningDays, state.planningDays, new Date(), true);
      } catch (error) {
        throw new RequestError(409, error.message);
      }
      const plans = changesByKey(new Map(current.state.planningDays.map(plan => [planKey(plan), plan])),
        new Map(state.planningDays.map(plan => [planKey(plan), plan])));
      const adjustments = changesByKey(new Map(Object.entries(current.state.overrides)), new Map(Object.entries(state.overrides)));
      db.prepare('UPDATE workspace SET revision = ?, data = ? WHERE id=1').run(revision + 1, JSON.stringify(state));
      audit(user.username, 'workspace_saved', { revision: revision + 1, changed, plans, adjustments, additions, customerChanges, agencyAdditions, agencyChanges });
      return { revision: revision + 1 };
    });
  }

  return { db, transaction, audit, readState, saveState };
}
