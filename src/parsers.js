import {assignedNames,uniqueNames} from './shiftNames.js';
import * as XLSX from 'xlsx';
import {isTestName,isProduction} from './exclusions.js';

export const SITES = ['CAL01', 'VAN01', 'VAN02'];
export const AGENCIES = ['Speedy', 'Maverick', 'DC'];
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export const nameKey = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, '');
export const normalizeAgency = value => {
  const text = clean(value);
  if (/^speedy(?: staffing)?$/i.test(text)) return 'Speedy';
  if (/^maverick(?: staffing)?$/i.test(text)) return 'Maverick';
  if (/^d\.?\s*c\.?$/i.test(text)) return 'DC';
  return text || 'Unspecified';
};

export function matchesIncidentFilters(incident, { site = 'All', shift = 'All', agency = 'All' } = {}) {
  if (!isProduction(incident)) return false;
  if (site !== 'All' && incident.site !== site) return false;
  if (shift !== 'All' && incident.shift && incident.shift !== shift) return false;
  if (agency !== 'All' && normalizeAgency(incident.agency).toLowerCase() !== agency.toLowerCase()) return false;
  return true;
}

export function repairWorksheetRange(ws) {
  let minR = Infinity, minC = Infinity, maxR = -1, maxC = -1;
  for (const key of Object.keys(ws)) {
    if (key[0] === '!') continue;
    const cell = XLSX.utils.decode_cell(key);
    minR = Math.min(minR, cell.r); minC = Math.min(minC, cell.c);
    maxR = Math.max(maxR, cell.r); maxC = Math.max(maxC, cell.c);
  }
  if (maxR >= 0) ws['!ref'] = XLSX.utils.encode_range({ r: minR, c: minC }, { r: maxR, c: maxC });
  return ws;
}

function rows(ws) {
  repairWorksheetRange(ws);
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
}

function nearestDate(month, day, now = new Date()) {
  const choices = [-1, 0, 1].map(offset => new Date(now.getFullYear() + offset, month, day, 12));
  return choices.sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
}

export function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parsePlanTitle(title, now = new Date()) {
  const text = clean(title);
  const match = text.match(/(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?:\s|$)/);
  if (!match) return null;
  const date = nearestDate(Number(match[1]) - 1, Number(match[2]), now);
  const headcount = Number(text.match(/(\d+)\s+Associates?/i)?.[1] || 0);
  const shift = /swing/i.test(text) ? 'Swing' : /night/i.test(text) ? 'Night' : /day/i.test(text) ? 'Day' : 'Unspecified';
  return { date: isoDate(date), headcount, shift, title: text };
}

function number(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function splitNames(value) {
  return String(value ?? '').split(/[\n,;&]+/).map(clean).filter(name => {
    if (!name || /new trainees?|support|team|admin|notes?/i.test(name)) return false;
    return /\p{L}/u.test(name);
  }).map(name => name.replace(/\b\d{1,2}:\d{2}\s*(?:AM|PM)?\b/ig, '').trim()).filter(Boolean);
}

export function parsePlanningWorkbook(arrayBuffer, now = new Date()) {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true, cellFormula: true });
  const planningDays = [];
  const employees = [];
  for (const site of SITES) {
    const ws = wb.Sheets[`${site} Shift Plan`];
    if (!ws) continue;
    const data = rows(ws);
    for (let r = 0; r < data.length; r++) {
      const header = data[r].map(clean);
      const processCol = header.findIndex(v => /^process$/i.test(v));
      const nameCol = header.findIndex(v => /^(name|associates|assicuates)$/i.test(v));
      if (processCol < 0 || nameCol < 0) continue;
      const info = parsePlanTitle(data[r - 1]?.find(v => /\d{1,2}\s*\/\s*\d{1,2}/.test(clean(v))), now);
      if (!info) continue;
      const accountCol = header.findIndex(v => /^account$/i.test(v));
      const uphCol = header.findIndex(v => /^uph$/i.test(v));
      const volumeCol = header.findIndex(v => /^volume$/i.test(v));
      const hoursCol = header.findIndex(v => /^(planned )?hours$/i.test(v));
      const notesCol = header.findIndex(v => /^notes$/i.test(v));
      let plannedHours = 0;
      let currentAccount = '';
      const plannedNames = new Set();
      const tasks = [];
      let rr = r + 1;
      for (; rr < data.length; rr++) {
        const next = data[rr].map(clean);
        if (next.findIndex(v => /^process$/i.test(v)) >= 0) break;
        if (next.some(v => /\d{1,2}\s*\/\s*\d{1,2}.*Associates?/i.test(v))) break;
        const process = clean(data[rr][processCol]);
        if (!process) {
          if (tasks.length) {
            const extra = splitNames(data[rr][nameCol]);
            tasks.at(-1).names.push(...extra);
            extra.forEach(n => plannedNames.add(n));
          }
          continue;
        }
        if (/^ttl|^req h\/?c/i.test(process)) continue;
        currentAccount = clean(data[rr][accountCol]) || currentAccount;
        const uph = number(data[rr][uphCol]);
        const volume = number(data[rr][volumeCol]);
        const explicitHours = number(data[rr][hoursCol]);
        const hours = explicitHours || (uph > 0 && volume > 0 ? volume / uph : 0);
        plannedHours += hours;
        splitNames(data[rr][nameCol]).forEach(n => plannedNames.add(n));
        if (hours || volume || data[rr][nameCol]) tasks.push({ account: currentAccount, process, uph, volume, hours, names: splitNames(data[rr][nameCol]), notes: clean(data[rr][notesCol]) });
      }
      const existing = planningDays.find(d => d.site === site && d.date === info.date && d.shift === info.shift);
      if (existing) {
        existing.plannedHours += plannedHours;
        existing.plannedNames = uniqueNames([...existing.plannedNames, ...plannedNames]);
        existing.plannedStaff = existing.plannedNames.length || Math.max(existing.plannedStaff, info.headcount);
        existing.tasks.push(...tasks);
      } else {
        const names = uniqueNames(plannedNames);
        planningDays.push({ site, date: info.date, shift: info.shift, plannedHours, plannedStaff: names.length || info.headcount, plannedNames: names, tasks, sourceTitle: info.title });
      }
      r = Math.max(r, rr - 1);
    }
  }
  const pool = wb.Sheets['Labor Pool'];
  if (pool) {
    const data = rows(pool);
    const headerRow = data.findIndex(row => row.some(v => /^name$/i.test(clean(v))));
    const header = (data[headerRow] || []).map(clean);
    const column = pattern => header.findIndex(v => pattern.test(v));
    const nameCol = Math.max(0, column(/^name$/i));
    const siteCol = column(/warehouse|site/i);
    const agencyCol = column(/agency/i);
    const positionCol = column(/position|role/i);
    const groupCol = column(/group|department/i);
    const notesCol = column(/notes?|status/i);
    for (const row of data.slice(Math.max(0, headerRow) + 1)) {
      const name = clean(row[nameCol]);
      if (!name || /^name$/i.test(name)) continue;
      employees.push({ name, site: clean(row[siteCol]), agency: normalizeAgency(row[agencyCol]), position: clean(row[positionCol]), group: clean(row[groupCol]), notes: clean(row[notesCol]) });
    }
  }
  return { planningDays: planningDays.sort((a,b) => a.date.localeCompare(b.date)), employees };
}

function parseWeekStart(sheetName, now = new Date()) {
  const match = clean(sheetName).match(/(\d{1,2})\s+([A-Za-z]+)\s*-\s*(\d{1,2})\s+([A-Za-z]+)/);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].toLowerCase());
  if (month < 0) return null;
  let date = new Date(now.getFullYear(), month, Number(match[1]), 12);
  const futureLimit = new Date(now); futureLimit.setDate(futureLimit.getDate() + 14);
  if (date > futureLimit) date = new Date(now.getFullYear() - 1, month, Number(match[1]), 12);
  return date;
}

function timeFraction(value) {
  if (value instanceof Date) return (value.getHours() * 3600 + value.getMinutes() * 60 + value.getSeconds()) / 86400;
  if (typeof value === 'number') return value % 1;
  const match = clean(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  if (match[4]) { if (/pm/i.test(match[4]) && hour < 12) hour += 12; if (/am/i.test(match[4]) && hour === 12) hour = 0; }
  return (hour * 3600 + Number(match[2]) * 60 + Number(match[3] || 0)) / 86400;
}

export function shiftFromStart(value) {
  const fraction = timeFraction(value);
  if (fraction === null) return 'Unspecified';
  const hour = fraction * 24;
  return hour >= 6 && hour < 18 ? 'Day' : 'Night';
}

export function paidHours(start, end, breakMinutes) {
  const s = timeFraction(start), e = timeFraction(end);
  if (s === null || e === null) return 0;
  const elapsed = ((e - s + 1) % 1) * 24;
  return Math.max(0, elapsed - Math.max(0, number(breakMinutes) - 30) / 60);
}

export function parseTimesheetWorkbook(arrayBuffer, now = new Date(), selectedSite = null) {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true, cellFormula: true });
  const byDay = new Map();
  const attendance = [];
  for (const sheetName of wb.SheetNames) {
    const weekStart = parseWeekStart(sheetName, now);
    if (!weekStart) continue;
    const data = rows(wb.Sheets[sheetName]);
    const headerRow = data.findIndex(row => row.some(v => /^warehouse$/i.test(clean(v))) && row.some(v => /first.*last.*name/i.test(clean(v))));
    if (headerRow < 0) continue;
    const header = data[headerRow].map(clean);
    const siteCol = header.findIndex(v => /^warehouse$/i.test(v));
    const agencyCol = header.findIndex(v => /^agency$/i.test(v));
    const nameCol = header.findIndex(v => /first.*last.*name/i.test(v));
    const positionCol = header.findIndex(v => /^position$/i.test(v));
    for (const row of data.slice(headerRow + 1)) {
      const rowSite = clean(row[siteCol]).toUpperCase();
      if (selectedSite && SITES.includes(rowSite) && rowSite !== selectedSite) continue;
      const site = selectedSite || rowSite;
      const name = clean(row[nameCol]);
      if (!SITES.includes(site) || !name || /waiting hours|offloading/i.test(name)) continue;
      for (let day = 0; day < 7; day++) {
        const startCol = 6 + day * 4;
        const hours = paidHours(row[startCol], row[startCol + 2], row[startCol + 1]);
        if (hours <= 0) continue;
        const shift = shiftFromStart(row[startCol]);
        const date = new Date(weekStart); date.setDate(weekStart.getDate() + day);
        const dateIso = isoDate(date);
        const key = `${site}|${dateIso}|${shift}`;
        if (!byDay.has(key)) byDay.set(key, { site, date: dateIso, shift, actualHours: 0, actualNames: [], agencies: {} });
        const record = byDay.get(key);
        record.actualHours += hours;
        if (!record.actualNames.some(n => nameKey(n) === nameKey(name))) record.actualNames.push(name);
        const agency = normalizeAgency(row[agencyCol]);
        record.agencies[agency] = (record.agencies[agency] || 0) + hours;
        attendance.push({ site, date: dateIso, shift, name, agency, position: clean(row[positionCol]), hours });
      }
    }
  }
  return { actualDays: [...byDay.values()].map(d => ({ ...d, actualHours: Math.round(d.actualHours * 100) / 100, actualStaff: d.actualNames.length })).sort((a,b) => a.date.localeCompare(b.date)), attendance };
}

function weekMonday(value) {
  let date;
  if (value instanceof Date) date = new Date(value);
  else if (typeof value === 'number') date = new Date(Date.UTC(1899, 11, 30 + value, 12));
  else {
    const text = clean(value);
    if (!text) return '';
    date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T12:00:00`) : new Date(text);
  }
  if (Number.isNaN(date.getTime())) return '';
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day);
  return isoDate(date);
}

export function parseWeeklyStaffWorkbook(arrayBuffer) {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true, cellFormula: true });
  const grouped = new Map();
  for (const sheetName of wb.SheetNames) {
    const data = rows(wb.Sheets[sheetName]);
    const headerRow = data.findIndex(row => row.some(v => /^(week( of)?|date)$/i.test(clean(v))) && row.some(v => /^(site|warehouse)$/i.test(clean(v))));
    if (headerRow < 0) continue;
    const header = data[headerRow].map(clean);
    const column = pattern => header.findIndex(v => pattern.test(v));
    const weekCol = column(/^(week( of)?|date)$/i);
    const siteCol = column(/^(site|warehouse)$/i);
    const agencyCol = column(/^agency$/i);
    const shiftCol = column(/^shift$/i);
    const countCol = column(/^(fixed staff|fixed headcount|headcount|staff count)$/i);
    const nameCol = column(/^(employee|associate|name|employee name)$/i);
    for (const row of data.slice(headerRow + 1)) {
      const week = weekMonday(row[weekCol]);
      const site = clean(row[siteCol]).toUpperCase();
      if (!week || !SITES.includes(site)) continue;
      const agency = agencyCol >= 0 ? normalizeAgency(row[agencyCol]) : 'Unspecified';
      if (isTestName(agency) || (nameCol >= 0 && isTestName(row[nameCol]))) continue;
      const rawShift = shiftCol >= 0 ? clean(row[shiftCol]) : 'Unspecified';
      const shift = /swing/i.test(rawShift) ? 'Swing' : /night/i.test(rawShift) ? 'Night' : /day/i.test(rawShift) ? 'Day' : 'Unspecified';
      const key = `${site}|${agency}|${shift}|${week}`;
      if (!grouped.has(key)) grouped.set(key, { site, week, agency, shift, fixedStaff: 0, names: new Set() });
      const record = grouped.get(key);
      if (countCol >= 0 && number(row[countCol]) > 0) record.fixedStaff += number(row[countCol]);
      else if (nameCol >= 0 && clean(row[nameCol])) record.names.add(nameKey(row[nameCol]));
    }
  }
  return [...grouped.values()].map(({ names, ...row }) => ({ ...row, fixedStaff: row.fixedStaff || names.size })).filter(row => row.fixedStaff > 0).sort((a,b) => a.week.localeCompare(b.week));
}

export function combineDaily(planningDays, actualDays, overrides = {}) {
  const map = new Map();
  for (const p of planningDays) {
    const shift = p.shift || p.shifts?.[0] || 'Unspecified';
    const names = p.plannedNames || [];
    const plannedNames = p.planVersion && p.tasks?.some(t=>t.assignments?.length) ? assignedNames(p.tasks) : uniqueNames(names);
    const plannedStaff = plannedNames.length || Math.max(0,(p.plannedStaff || 0)-names.length);
    map.set(`${p.site}|${p.date}|${shift}`, { ...p, plannedNames, plannedStaff, shift, actualHours: 0, actualStaff: 0, actualNames: [] });
  }
  for (const a of actualDays) {
    const shift = a.shift || 'Unspecified';
    const key = `${a.site}|${a.date}|${shift}`;
    map.set(key, { ...(map.get(key) || { site: a.site, date: a.date, shift, plannedHours: 0, plannedStaff: 0, plannedNames: [], tasks: [] }), ...a, shift });
  }
  return [...map.values()].map(row => {
    const override = overrides[`${row.site}|${row.date}|${row.shift}`] || overrides[`${row.site}|${row.date}`] || {};
    const merged = { ...row, ...override };
    if(row.planVersion) Object.assign(merged,{plannedHours:row.plannedHours,plannedStaff:row.plannedStaff});
    return { ...merged, hourGap: merged.actualHours - merged.plannedHours, staffGap: merged.actualStaff - merged.plannedStaff };
  }).sort((a,b) => b.date.localeCompare(a.date));
}

export function turnoverByWeek(attendance) {
  const people = new Map();
  for (const row of attendance) {
    if (!isProduction(row)) continue;
    const agency = normalizeAgency(row.agency);
    const shift = row.shift || 'Unspecified';
    const key = `${row.site}|${agency}|${shift}|${nameKey(row.name)}`;
    if (!people.has(key)) people.set(key, { site: row.site, agency, shift, name: row.name, dates: [] });
    people.get(key).dates.push(row.date);
  }
  const weekKey = dateText => {
    const d = new Date(`${dateText}T12:00:00`);
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return isoDate(d);
  };
  const latest = [...attendance].sort((a,b) => b.date.localeCompare(a.date))[0]?.date;
  const weeks = new Map();
  for (const person of people.values()) {
    const dates = [...new Set(person.dates)].sort();
    const first = weekKey(dates[0]), last = weekKey(dates.at(-1));
    for (const date of dates) {
      const week = weekKey(date), key = `${person.site}|${person.agency}|${person.shift}|${week}`;
      if (!weeks.has(key)) weeks.set(key, { site: person.site, agency: person.agency, shift: person.shift, week, active: new Set(), starts: 0, exits: 0 });
      weeks.get(key).active.add(nameKey(person.name));
    }
    const firstKey = `${person.site}|${person.agency}|${person.shift}|${first}`;
    if (weeks.has(firstKey)) weeks.get(firstKey).starts++;
    const lastKey = `${person.site}|${person.agency}|${person.shift}|${last}`;
    if (weeks.has(lastKey) && latest && dates.at(-1) < latest) weeks.get(lastKey).exits++;
  }
  return [...weeks.values()].map(w => ({ ...w, active: w.active.size, starts: w.starts, exits: w.exits, turnoverRate: w.active.size ? w.exits / w.active.size : 0 })).sort((a,b) => a.week.localeCompare(b.week));
}

