import { mergeEvents, exportEventsJSON } from './eventImport.js';
import {version} from '../package.json'
import {checkLocked} from '../electron/shiftTime.mjs'
import {planView,bindPlan,planShifts,hasPlanDrafts,keepDrafts,clearDrafts} from './planView.js'
import {agencyList,workforce} from './agencies.js'
import {isProduction,isTestName} from './exclusions.js'
import './styles.css';
import * as XLSX from 'xlsx';
import { blankState, clearState, loadState, saveState } from './storage.js';
import { SITES, combineDaily, matchesIncidentFilters, nameKey, normalizeAgency, parseWeeklyStaffWorkbook, turnoverByWeek } from './parsers.js';

import {clockView,bindClock} from './clockView.js';
import {bindUpdates} from './updates.js';
import { account, bindAccountForm, changePassword, loadSharedState, online, passwordForm, request, requireAccount, saveSharedState, signOut } from './online.js';
const VERSION = 'v'+version;
document.title = 'LMS '+VERSION;
const INCIDENT_TYPES = ['No Call No Show', 'Safety Accidents and Incidents', 'Quality Incidents', 'Productivity Loss', 'Discipline Violations', 'Customer Complaints', 'Carrier Issues'];
let state = blankState();
let view = 'overview';
let editingIncident = null;

const app = document.querySelector('#app');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[c]);
const fmt = (n, digits = 1) => Number(n || 0).toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dateLabel = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${value}T12:00:00`));

function icon(name) {
  const paths = {
    overview: '<path d="M4 13h6V4H4v9zm0 7h6v-5H4v5zm10 0h6v-9h-6v9zm0-16v5h6V4h-6z"/>',
    clock: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 11h5v-2h-4V6h-2v7h1z"/>',
    alert: '<path d="M1 21h22L12 2 1 21zm12-3h-2v2h2v-2zm0-2h-2v-5h2v5z"/>',
    people: '<path d="M16 11c1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3 1.3 3 3 3zM8 11c1.7 0 3-1.3 3-3S9.7 5 8 5 5 6.3 5 8s1.3 3 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0c-.3 0-.7 0-1 .1 1.2.9 2 2 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z"/>',
    data: '<path d="M12 2C6.5 2 2 3.8 2 6v12c0 2.2 4.5 4 10 4s10-1.8 10-4V6c0-2.2-4.5-4-10-4zm0 2c4.4 0 8 1.3 8 2s-3.6 2-8 2-8-1.3-8-2 3.6-2 8-2zm0 16c-4.4 0-8-1.3-8-2v-2.1c1.8 1.3 4.8 2.1 8 2.1s6.2-.8 8-2.1V18c0 .7-3.6 2-8 2z"/>',
    upload: '<path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/>'
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.overview}</svg>`;
}

function filteredDaily() {
  const days = combineDaily(state.planningDays, work.actualDays, state.overrides);
  const selected = state.settings.selectedSite;
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - Number(state.settings.selectedRange || 28));
  return days.filter(d => d.site === selected && (state.settings.selectedShift === 'All' || d.shift === state.settings.selectedShift) && (state.settings.selectedRange === 'all' || new Date(`${d.date}T12:00:00`) >= cutoff));
}

let work
function sameAgency(left, right) {
  return normalizeAgency(left).toLowerCase() === normalizeAgency(right).toLowerCase();
}
function agencies() {
  return agencyList(state,view==='labor'?null:state.settings.selectedSite)
}
function render() {
  if(view!=='clock') work=workforce(state)
  if(!agencies().includes(state.settings.selectedAgency)) state.settings.selectedAgency='All'
  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand"><div class="brand-mark">LMS</div><div><strong>LMS</strong> <span>${VERSION}</span></div></div>
        <nav>
          ${navButton('overview', 'overview', 'Overview')}
          ${navButton('plan', 'data', 'Shift Plan')}
          ${navButton('clock', 'clock', 'Clock reports')}
          ${navButton('daily', 'clock', 'Planning & time')}
          ${navButton('labor', 'people', 'Shared labor pool')}
          ${navButton('turnover', 'people', 'Staff turnover')}
          ${navButton('incidents', 'alert', 'Operational events')}
        </nav>
        ${online ? `<div class="online-account"><button class="secondary" data-view="account">${escapeHtml(account.username)} · ${account.role === 'admin' ? 'Admin' : 'Account'}</button><button class="text-button" id="signOut">Sign out</button></div>` : '<div class="offline-note"><span></span><div><strong>Offline mode</strong><small>Data stays on this device</small></div></div>'}
      </aside>
      <main>
        <header class="topbar">
          <button class="menu-button" id="menuButton" aria-label="Toggle navigation">☰</button>
          <div class="site-actions">
            <div class="site-switch" role="group" aria-label="Warehouse site">
              ${SITES.map(site => `<button data-site="${site}" class="${state.settings.selectedSite === site ? 'active' : ''}">${site}</button>`).join('')}
            </div>
            ${online ? '<button id="refreshWorkspace" title="Load the latest shared data">Refresh</button>' : ''}
          </div>
          <div class="topbar-controls"><label class="shift-select">Shift <select id="shiftSelect"><option>All</option>${planShifts(state).map(s=>'<option>'+escapeHtml(s)+'</option>').join('')}</select></label><label class="range-select">Range <select id="rangeSelect"><option value="14">14 days</option><option value="28">28 days</option><option value="90">90 days</option><option value="all">All history</option></select></label><button class="theme-toggle" id="themeToggle" aria-label="Switch color theme"><span class="theme-icon">${state.settings.theme === 'light' ? '☾' : '☀'}</span><span class="theme-label">${state.settings.theme === 'light' ? 'Dark' : 'Light'}</span></button></div>
        </header>
        <section class="content">${renderView()}</section>
      </main>
    </div>
    <div id="toast" aria-live="polite"></div>
  `;
  document.querySelector('#rangeSelect').value = state.settings.selectedRange;
  document.querySelector('#shiftSelect').value = state.settings.selectedShift;
  document.documentElement.dataset.theme = state.settings.theme;
  bindCommon();
  bindView();
}

function navButton(id, glyph, label) {
  return `<button data-view="${id}" class="${view === id ? 'active' : ''}">${icon(glyph)}<span>${label}</span></button>`;
}

function renderView() {
  if (view === 'account' && online) return accountView();
  if(view==='clock') return clockView(state,escapeHtml);
  if (view === 'daily') return dailyView();
  if (view === 'labor') return laborPoolView();
  if (view === 'incidents') return incidentsView();
  if (view === 'turnover') return turnoverView();
  if (view === 'plan') return planView(state,escapeHtml);
  return overviewView();
}

function accountView() {
  const admin = account.role === 'admin';
  return `<div class="page-title"><div><h1>${admin ? 'Administration' : 'Account'}</h1><span>${escapeHtml(account.username)} · ${SITES.join(', ')}</span></div></div>
    <div class="account-layout">${admin ? `<section class="panel"><form id="createAccount" class="account-form"><h2>Create a user account</h2>
      <label>Username<input name="username" autocomplete="off" required minlength="2" maxlength="48" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{1,47}"></label>
      <label>Temporary password<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label>
      <p role="status" aria-live="polite"></p><button type="submit" class="primary">Create account</button></form>
      <a class="text-button audit-link" href="/api/audit" download="lms-audit.jsonl">Download audit log</a></section>` : ''}
    <section class="panel" id="changePassword">${passwordForm('Change password', 'Save password')}</section></div>`;
}

function empty(message, action = '') {
  return `<div class="empty"><div class="empty-symbol">＋</div><h3>No matching data yet</h3><p>${message}</p>${action ? `<button class="primary" data-view="plan">${action}</button>` : ''}</div>`;
}

function overviewView() {
  const days = filteredDaily();
  const plannedHours = days.reduce((s,d) => s + d.plannedHours, 0);
  const actualHours = days.reduce((s,d) => s + d.actualHours, 0);
  const plannedStaff = days.reduce((s,d) => s + d.plannedStaff, 0);
  const actualStaff = days.reduce((s,d) => s + d.actualStaff, 0);
  const incidents = state.incidents.filter(isProduction).filter(i => i.site === state.settings.selectedSite && (state.settings.selectedShift === 'All' || !i.shift || i.shift === state.settings.selectedShift));
  const recent = [...days].sort((a,b) => b.date.localeCompare(a.date)).slice(0, 10).reverse();
  return `
    <div class="page-title"><div><p>WORKFORCE CONTROL</p><h1>${state.settings.selectedSite} operating overview</h1><span>Planning versus paid time, attendance and agency events</span></div><button class="primary" data-view="plan">Open Shift Plan</button></div>
    <div class="kpi-grid">
      ${kpi('Planned hours', fmt(plannedHours), days.length ? `${days.length} reporting days` : 'Awaiting shift plan', 'neutral')}
      ${kpi('Actual paid hours', fmt(actualHours), `${signed(actualHours - plannedHours)} vs plan`, actualHours - plannedHours > 0 ? 'bad' : 'good')}
      ${kpi('Staff gap', signed(actualStaff - plannedStaff, 0), `${actualStaff} actual / ${plannedStaff} planned`, actualStaff < plannedStaff ? 'bad' : 'good')}
      ${kpi('Operational events', incidents.length, `${incidents.filter(i => i.status !== 'Closed').length} open`, incidents.some(i => i.severity === 'Critical') ? 'bad' : 'neutral')}
    </div>
    <div class="dashboard-grid">
      <article class="panel chart-panel"><div class="panel-head"><div><h2>Hours by day</h2><p>Planned and actual paid hours</p></div><span class="legend"><i class="planned"></i>Plan <i class="actual"></i>Actual</span></div>${recent.length ? barChart(recent) : empty('Create a shift plan and import a clock report to see the daily variance.', 'Open Shift Plan')}</article>
      <article class="panel"><div class="panel-head"><div><h2>Attention required</h2><p>Largest recent hour gaps</p></div></div>${varianceList(days)}</article>
    </div>
    <article class="panel"><div class="panel-head"><div><h2>Daily position</h2><p>Most recent combined records</p></div><button class="text-button" data-view="daily">Open detailed view</button></div>${days.length ? dailyTable([...days].sort((a,b) => b.date.localeCompare(a.date)).slice(0, 7), false) : empty('No daily records are available for this site and date range.')}</article>
    <article class="panel"><div class="panel-head"><div><h2>${online ? 'Workspace backup' : 'Device backup'}</h2><p>${online ? 'Export shared records or import an existing LMS backup.' : 'Move local records between Windows and PDA devices'}</p></div></div><div class="backup-actions"><button class="secondary" id="exportBackup">Export JSON backup</button><label class="secondary file-button">Restore JSON backup<input type="file" id="restoreBackup" accept=".json,application/json"></label>${online ? '' : '<button class="danger-button" id="resetData">Clear all local data</button>'}</div></article>
  `;
}

function kpi(label, value, detail, tone) {
  return `<article class="kpi ${tone}"><p>${label}</p><strong>${value}</strong><span>${detail}</span></article>`;
}

function signed(value, digits = 1) {
  const n = Number(value || 0); return `${n > 0 ? '+' : ''}${fmt(n, digits)}`;
}

function barChart(days) {
  const max = Math.max(1, ...days.flatMap(d => [d.plannedHours, d.actualHours]));
  return `<div class="bars">${days.map(d => `<div class="bar-day" title="${escapeHtml(dateLabel(d.date))}: ${fmt(d.plannedHours)} planned, ${fmt(d.actualHours)} actual"><div class="bar-pair"><i class="planned" style="height:${d.plannedHours / max * 100}%"></i><i class="actual" style="height:${d.actualHours / max * 100}%"></i></div><small>${new Date(`${d.date}T12:00:00`).toLocaleDateString('en-CA',{weekday:'short',day:'numeric'})}</small></div>`).join('')}</div>`;
}

function varianceList(days) {
  if (!days.length) return empty('Save a shift plan and import a clock report to review variance.');
  const rows = [...days].sort((a,b) => Math.abs(b.hourGap) - Math.abs(a.hourGap)).slice(0, 5);
  return `<div class="variance-list">${rows.map(d => `<button data-open-day="${d.date}"><span class="variance-date">${dateLabel(d.date)}</span><span>${d.staffGap < 0 ? `${Math.abs(d.staffGap)} staff short` : `${signed(d.staffGap,0)} staff`}</span><strong class="${Math.abs(d.hourGap) > 8 ? 'danger' : ''}">${signed(d.hourGap)} h</strong></button>`).join('')}</div>`;
}

function dailyView() {
  const days = filteredDaily();
  return `<div class="page-title"><div><p>DAILY RECONCILIATION</p><h1>Planning and paid-time variance</h1><span>Edit generated plans in Shift Plan. Daily gaps show actual minus planned.</span></div><button class="primary" data-view="plan">Open Shift Plan</button></div>
    <article class="panel daily-panel">${days.length ? dailyTable(days, true) : empty('Create a shift plan and import a clock report to build this reconciliation.', 'Open Shift Plan')}</article>`;
}

function varianceNote(day, field, label) {
  return `<td class="variance-note"><textarea rows="2" maxlength="10000" data-day="${escapeHtml(day.date)}"
    data-shift="${escapeHtml(day.shift)}" data-field="${field}"
    aria-label="${label} ${escapeHtml(day.date)} ${escapeHtml(day.shift)}">${escapeHtml(day[field])}</textarea></td>`;
}

function dailyTable(days, editable) {
  return `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Shift</th><th class="num">Planned hours</th><th class="num">Actual hours</th><th class="num">Hours gap</th><th class="num">Planned staff</th><th class="num">Actual staff</th><th class="num">Staff gap</th>${editable ? '<th>Source</th><th class="note-heading">Site notes</th><th class="note-heading">Admin notes</th>' : ''}</tr></thead><tbody>${days.map(d => `<tr><td><strong>${dateLabel(d.date)}</strong><small>${d.site}</small></td><td><span class="shift-badge ${escapeHtml(String(d.shift).toLowerCase())}">${escapeHtml(d.shift || 'Unspecified')}</span></td>${editable && !d.planVersion ? editCell(d,'plannedHours',1) : numberCell(d.plannedHours)}${editable ? editCell(d,'actualHours',1) : numberCell(d.actualHours)}<td class="num"><span class="pill ${d.hourGap < 0 ? 'warn' : d.hourGap > 0 ? 'danger' : 'ok'}">${signed(d.hourGap)}</span></td>${editable && !d.planVersion ? editCell(d,'plannedStaff',0) : numberCell(d.plannedStaff,0)}${editable ? editCell(d,'actualStaff',0) : numberCell(d.actualStaff,0)}<td class="num"><span class="pill ${d.staffGap < 0 ? 'warn' : d.staffGap > 0 ? 'danger' : 'ok'}">${signed(d.staffGap,0)}</span></td>${editable ? `<td><span class="source-tags">${d.tasks?.length ? 'Plan' : ''}${d.actualNames?.length ? ' Time' : ''}</span></td>${varianceNote(d,'siteNotes','Site notes')}${varianceNote(d,'adminNotes','Admin notes')}` : ''}</tr>`).join('')}</tbody></table></div>`;
}

function numberCell(value, digits=1) { return `<td class="num">${fmt(value,digits)}</td>`; }
function editCell(d, field, digits) { return `<td class="num editable-cell"><input type="number" step="${digits ? '0.1':'1'}" min="0" data-day="${d.date}" data-shift="${escapeHtml(d.shift)}" data-field="${field}" value="${Number(d[field] || 0).toFixed(digits)}" aria-label="${field} ${d.date} ${escapeHtml(d.shift)}"></td>`; }

function sharedLaborPool() {
  const people = new Map();
  const get = name => {
    const key = nameKey(name);
    if (!people.has(key)) people.set(key, { name, agencies: new Set(), sites: new Set(), shifts: new Set(), positions: new Set(), hours: 0, lastWorked: '' });
    return people.get(key);
  };
  for (const employee of [...(state.employees||[]),...work.roster]) {
    if (!employee.name || !isProduction(employee)) continue;
    const person = get(employee.name);
    const agency = normalizeAgency(employee.agency);
    if (agency !== 'Unspecified') person.agencies.add(agency);
    String(employee.site || '').split(/[,;/]+/).map(v => v.trim().toUpperCase()).filter(v => SITES.includes(v)).forEach(v => person.sites.add(v));
    if (employee.position) person.positions.add(employee.position);
  }
  for (const row of work.attendance) {
    if (!row.name) continue;
    const person = get(row.name);
    person.agencies.add(normalizeAgency(row.agency));
    if (SITES.includes(row.site)) person.sites.add(row.site);
    if (row.shift) person.shifts.add(row.shift);
    if (row.position) person.positions.add(row.position);
    person.hours += Number(row.hours || 0);
    if (!person.lastWorked || row.date > person.lastWorked) person.lastWorked = row.date;
  }
  return [...people.values()].map(person => ({ ...person, agencies: [...person.agencies], sites: [...person.sites].sort(), shifts: [...person.shifts].sort(), positions: [...person.positions] })).sort((a,b) => a.name.localeCompare(b.name));
}

function laborPoolView() {
  const all = sharedLaborPool();
  const agency = state.settings.selectedAgency;
  const rows = all.filter(person => agency === 'All' || person.agencies.some(name => sameAgency(name, agency)));
  const multiSite = rows.filter(person => person.sites.length > 1).length;
  const fixedRows = [...(state.weeklyStaff || []).filter(isProduction)].filter(row => agency === 'All' || sameAgency(row.agency, agency)).sort((a,b) => b.week.localeCompare(a.week));
  return `<div class="page-title"><div><p>SHARED WORKFORCE</p><h1>Labor pool by staffing agency</h1><span>One associate record can be assigned across CAL01, VAN01 and VAN02.</span></div><label class="primary file-button">Upload weekly fixed staff<input type="file" data-import="weeklyStaff" accept=".xlsx,.xls"></label></div>
    ${agencySwitch()}
    <div class="kpi-grid labor-kpis">${kpi('Visible associates',rows.length,agency === 'All' ? 'All staffing agencies' : escapeHtml(agency),'neutral')}${agencies().map(a=>kpi(escapeHtml(a),all.filter(p=>p.agencies.some(name => sameAgency(name, a))).length,'Shared associate records','neutral')).join('')}${kpi('Multi-site',multiSite,'Worked at more than one site','good')}</div>
    <article class="panel"><div class="panel-head"><div><h2>Weekly fixed staffing</h2><p>Uploaded baseline used for site attrition calculations</p></div><button class="text-button" id="downloadStaffTemplate">Download upload template</button></div>${fixedRows.length ? `<div class="table-scroll"><table><thead><tr><th>Week of</th><th>Site</th><th>Agency</th><th>Shift</th><th class="num">Fixed staff</th></tr></thead><tbody>${fixedRows.slice(0,30).map(row => `<tr><td>${dateLabel(row.week)}</td><td>${row.site}</td><td>${escapeHtml(row.agency)}</td><td>${escapeHtml(row.shift)}</td><td class="num">${row.fixedStaff}</td></tr>`).join('')}</tbody></table></div>` : empty('Upload a weekly fixed-staff workbook to establish the attrition denominator.')}</article>
    <article class="panel"><div class="panel-head"><div><h2>Associate directory</h2><p>Agency, site and shift assignments consolidated from master data and clock reports</p></div></div>${rows.length ? `<div class="table-scroll"><table class="labor-table"><thead><tr><th>Associate</th><th>Agency</th><th>Sites worked</th><th>Shifts</th><th>Position</th><th class="num">Historical hours</th><th>Last worked</th></tr></thead><tbody>${rows.map(p=>`<tr><td><strong>${escapeHtml(p.name)}</strong></td><td>${p.agencies.map(a=>`<span class="agency-badge ${escapeHtml(a.toLowerCase())}">${escapeHtml(a)}</span>`).join(' ') || 'Unspecified'}</td><td>${p.sites.map(s=>`<span class="site-chip">${s}</span>`).join(' ') || 'Not assigned'}</td><td>${p.shifts.join(', ') || '—'}</td><td>${escapeHtml(p.positions.join(', ') || '—')}</td><td class="num">${fmt(p.hours)}</td><td>${p.lastWorked ? dateLabel(p.lastWorked) : 'Master list only'}</td></tr>`).join('')}</tbody></table></div>` : empty('No associates match this staffing agency.')}</article>`;
}

function agencySwitch() {
  return `<div class="agency-switch" role="group" aria-label="Staffing agency">${['All',...agencies()].map(agency=>`<button data-agency="${escapeHtml(agency)}" class="${state.settings.selectedAgency === agency ? 'active' : ''}">${escapeHtml(agency)}</button>`).join('')}</div>`;
}

function filteredIncidents(site = state.settings.selectedSite) {
  return state.incidents.filter(incident => matchesIncidentFilters(incident, {
    site,
    shift: state.settings.selectedShift,
    agency: state.settings.selectedAgency
  }));
}

function incidentAgencyLabel() {
  return state.settings.selectedAgency === 'All' ? 'all agencies' : state.settings.selectedAgency;
}

function incidentsView() {
  const incidents = filteredIncidents().sort((a,b) => b.date.localeCompare(a.date));
  const performance = incidentPerformance();
  return `<div class="page-title"><div><p>AGENCY PERFORMANCE LOG</p><h1>Operational events</h1><span>JSON backups include all sites. Excel downloads follow the current filters.</span></div><div class="page-actions"><div class="page-actions"><button class="secondary" id="exportEventsJSON">Export events JSON</button>${eventsImportButton()}</div><button class="secondary" id="exportSiteEvents">Download filtered events</button><button class="primary" id="addIncident">＋ Add event</button></div></div>
    <div class="filter-strip"><span>Agency</span>${agencySwitch()}<small>Showing ${escapeHtml(incidentAgencyLabel())} at ${state.settings.selectedSite}</small></div>
    <article class="panel performance-panel"><div class="panel-head"><div><h2>Site performance comparison</h2><p>${escapeHtml(incidentAgencyLabel())} · lower event counts and hours lost indicate better performance</p></div><div class="page-actions"><button class="text-button" id="exportIncidentAnalysis">Download analysis</button><button class="text-button" id="downloadIncidentChart">Download chart</button></div></div>${incidentBarChart(performance)}<div class="performance-metrics">${performance.map(row => `<div><strong>${row.site}</strong><span>${row.total} events · ${row.open} open · ${fmt(row.hoursLost)} hours lost</span></div>`).join('')}</div></article>
    <div class="incident-layout"><article class="panel incident-list"><div class="incident-summary">${INCIDENT_TYPES.map(type => `<div><strong>${incidents.filter(i => i.type === type).length}</strong><span>${type}</span></div>`).join('')}</div>${incidents.length ? `<div class="event-list">${incidents.map(incidentCard).join('')}</div>` : empty(`No ${escapeHtml(incidentAgencyLabel())} events match the selected site and shift.`)}</article><aside class="panel event-form-wrap ${editingIncident ? 'open' : ''}">${incidentForm()}</aside></div>`;
}

function incidentPerformance() {
  return SITES.map(site => {
    const rows = filteredIncidents(site);
    return { site, total: rows.length, open: rows.filter(i => i.status !== 'Closed').length, serious: rows.filter(i => ['High','Critical'].includes(i.severity)).length, hoursLost: rows.reduce((sum,i) => sum + Number(i.hoursLost || 0), 0) };
  });
}

function incidentBarChart(rows) {
  const max = Math.max(1, ...rows.map(row => row.total));
  return `<div class="site-performance-chart" id="incidentPerformanceChart">${rows.map(row => `<div class="site-performance-row"><strong>${row.site}</strong><div class="site-performance-track"><i style="width:${row.total / max * 100}%"></i></div><b>${row.total}</b></div>`).join('')}</div>`;
}

function incidentCard(i) {
  return `<button class="event-card" data-edit-incident="${escapeHtml(i.id)}"><span class="severity ${escapeHtml(String(i.severity).toLowerCase())}">${escapeHtml(i.severity)}</span><div><strong>${escapeHtml(i.type)}</strong><p>${escapeHtml(i.person || 'No person specified')} · ${escapeHtml(i.agency || 'Agency not specified')}</p><small>${dateLabel(i.date)} · ${escapeHtml(i.shift || 'Shift not specified')} · ${escapeHtml(i.status)}</small></div><span>›</span></button>`;
}

function incidentForm() {
  const i = state.incidents.find(x => x.id === editingIncident) || { date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' }), type: INCIDENT_TYPES[0], severity: 'Moderate', status: 'Open', shift: state.settings.selectedShift === 'All' ? 'Day' : state.settings.selectedShift, agency: state.settings.selectedAgency === 'All' ? 'Speedy' : state.settings.selectedAgency };
  return `<div class="panel-head"><div><h2>${editingIncident ? 'Update event' : 'New event'}</h2><p>${state.settings.selectedSite}</p></div><button class="close-form" id="closeIncident" aria-label="Close">×</button></div><form id="incidentForm">
    <label>Date<input required type="date" name="date" value="${escapeHtml(i.date)}"></label>
    <label>Category<select name="type">${INCIDENT_TYPES.map(t => `<option ${i.type===t?'selected':''}>${t}</option>`).join('')}</select></label>
    <div class="form-row"><label>Severity<select name="severity">${['Low','Moderate','High','Critical'].map(v=>`<option ${i.severity===v?'selected':''}>${v}</option>`).join('')}</select></label><label>Status<select name="status">${['Open','Under review','Closed'].map(v=>`<option ${i.status===v?'selected':''}>${v}</option>`).join('')}</select></label></div>
    <div class="form-row"><label>Person<input name="person" value="${escapeHtml(i.person)}" placeholder="Employee name"></label><label>Agency<select name="agency">${[...new Set([...agencies(),i.agency,'Other'].filter(Boolean))].map(v=>`<option ${i.agency===v?'selected':''}>${escapeHtml(v)}</option>`).join('')}</select></label></div>
    <label>Shift<select name="shift">${['Day','Swing','Night'].map(v=>`<option ${i.shift===v?'selected':''}>${v}</option>`).join('')}</select></label>
    <label>Details<textarea required name="details" rows="5" placeholder="What happened, immediate action and follow-up">${escapeHtml(i.details)}</textarea></label>
    <label>Hours lost<input type="number" min="0" step="0.25" name="hoursLost" value="${Number(i.hoursLost || 0)}"></label>
    <div class="form-actions">${editingIncident ? '<button type="button" class="danger-button" id="deleteIncident">Delete</button>' : '<span></span>'}<button class="primary" type="submit">Save event</button></div>
  </form>`;
}

function turnoverView() {
  const rawSeries = turnoverByWeek(work.attendance).filter(w => w.site === state.settings.selectedSite && (state.settings.selectedShift === 'All' || w.shift === state.settings.selectedShift) && (state.settings.selectedAgency === 'All' || sameAgency(w.agency, state.settings.selectedAgency)));
  const fixedSeries = (state.weeklyStaff || []).filter(isProduction).filter(w => w.site === state.settings.selectedSite && (state.settings.selectedShift === 'All' || w.shift === state.settings.selectedShift) && (state.settings.selectedAgency === 'All' || sameAgency(w.agency, state.settings.selectedAgency)));
  const weeks = new Map();
  for (const row of rawSeries) {
    const current = weeks.get(row.week) || { site: row.site, week: row.week, active: 0, starts: 0, exits: 0, fixedStaff: 0 };
    current.active += row.active; current.starts += row.starts; current.exits += row.exits;
    weeks.set(row.week,current);
  }
  for (const row of fixedSeries) {
    const current = weeks.get(row.week) || { site: row.site, week: row.week, active: 0, starts: 0, exits: 0, fixedStaff: 0 };
    current.fixedStaff += Number(row.fixedStaff || 0); weeks.set(row.week,current);
  }
  const series = [...weeks.values()].map(row => ({ ...row, attritionRate: row.fixedStaff ? row.exits / row.fixedStaff : null })).sort((a,b)=>a.week.localeCompare(b.week));
  const employees = sharedLaborPool().filter(e => e.sites.includes(state.settings.selectedSite) && (state.settings.selectedAgency === 'All' || e.agencies.some(name => sameAgency(name, state.settings.selectedAgency))));
  const inactive = state.employees.filter(isProduction).filter(e => !e.site && /left|disqualified|terminated|inactive/i.test(e.notes));
  const recent = series.slice(-12);
  const latestWithFixed = [...series].reverse().find(row => row.fixedStaff > 0);
  return `<div class="page-title"><div><p>HISTORICAL ATTENDANCE</p><h1>Staff turnover and attrition</h1><span>Weekly attrition uses uploaded fixed staff as the denominator and attendance-derived exits.</span></div><label class="primary file-button">Upload weekly fixed staff<input type="file" data-import="weeklyStaff" accept=".xlsx,.xls"></label></div>${agencySwitch()}
    <div class="kpi-grid turnover-kpis">${kpi('Current labour pool',employees.length,'Site and flexible workers','neutral')}${kpi('Weekly fixed staff',latestWithFixed?.fixedStaff || 0,latestWithFixed ? `Week of ${dateLabel(latestWithFixed.week)}` : 'Upload weekly staffing','neutral')}${kpi('Recent exits',recent.reduce((s,w)=>s+w.exits,0),'Attendance-derived departures','bad')}${kpi('Latest attrition',latestWithFixed?.attritionRate == null ? '—' : `${(latestWithFixed.attritionRate*100).toFixed(1)}%`,'Exits ÷ fixed staff','bad')}</div>
    <div class="dashboard-grid"><article class="panel chart-panel"><div class="panel-head"><div><h2>Weekly active staff</h2><p>Distinct people with paid hours</p></div></div>${recent.length ? lineChart(recent) : empty('Import clock reports to build attendance-based turnover history.')}</article><article class="panel"><div class="panel-head"><div><h2>Method</h2><p>How attrition is calculated</p></div></div><div class="method"><p><strong>Fixed staff</strong> Weekly headcount uploaded by site, agency and shift.</p><p><strong>Exit</strong> Last observed paid week before the latest imported work date.</p><p><strong>Attrition rate</strong> Attendance-derived exits divided by uploaded fixed staff.</p><p class="note">Upload columns: Week of, Site, Agency, Shift and Fixed Staff. One employee per row using a Name column is also supported.</p></div></article></div>
    <article class="panel"><div class="panel-head"><div><h2>Weekly movement</h2><p>Attendance-derived movement with uploaded fixed staffing</p></div><button class="text-button" id="downloadStaffTemplate">Download upload template</button></div>${series.length ? `<div class="table-scroll"><table><thead><tr><th>Week of</th><th class="num">Active staff</th><th class="num">Fixed staff</th><th class="num">Starts</th><th class="num">Exits</th><th class="num">Attrition</th></tr></thead><tbody>${[...series].reverse().map(w=>`<tr><td>${dateLabel(w.week)}</td><td class="num">${w.active}</td><td class="num">${w.fixedStaff || '—'}</td><td class="num positive">${w.starts}</td><td class="num negative">${w.exits}</td><td class="num">${w.attritionRate == null ? '—' : `${(w.attritionRate*100).toFixed(1)}%`}</td></tr>`).join('')}</tbody></table></div>` : empty('No weekly attendance or fixed-staff history is available.')}</article>`;
}

function lineChart(rows) {
  const max = Math.max(1,...rows.map(r=>r.active));
  const points = rows.map((r,i)=>`${20 + i*(560/Math.max(1,rows.length-1))},${180-r.active/max*150}`).join(' ');
  return `<svg class="line-chart" viewBox="0 0 600 220" role="img" aria-label="Weekly active staff"><line x1="20" y1="180" x2="580" y2="180"/><polyline points="${points}"/><g>${rows.map((r,i)=>`<circle cx="${20+i*(560/Math.max(1,rows.length-1))}" cy="${180-r.active/max*150}" r="5"><title>${dateLabel(r.week)}: ${r.active}</title></circle>`).join('')}</g></svg><div class="chart-labels"><span>${dateLabel(rows[0].week)}</span><strong>Peak ${max}</strong><span>${dateLabel(rows.at(-1).week)}</span></div>`;
}

async function refreshWorkspace(event) {
  if (editingIncident && !confirm('Refresh shared data and discard the unsaved event edit?')) return;
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = 'Refreshing…';
  app.inert = true;
  try {
    const latest = await loadSharedState(raw => normalizeState({ ...raw, settings: state.settings }));
    keepDrafts(state,latest);
    state = latest;
    editingIncident = null;
    render();
    showToast(hasPlanDrafts(state) ? 'Shared data refreshed. Your plan drafts are still open.' : 'Shared data refreshed.', 'success');
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Refresh';
    showToast(error.message, 'error');
  } finally {
    app.inert = false;
  }
}

function bindCommon() {
  document.querySelector('#refreshWorkspace')?.addEventListener('click', refreshWorkspace);
  bindUpdates(state, VERSION);
  document.querySelector('#signOut')?.addEventListener('click', () => {
    if (hasPlanDrafts(state) && !confirm('Sign out and discard your unsaved shift plan drafts?')) return;
    signOut(() => clearDrafts(state)).catch(error => showToast(error.message, 'error'));
  });
  document.querySelectorAll('[data-view]').forEach(el => el.addEventListener('click', () => { view = el.dataset.view; editingIncident = null; render(); }));
  document.querySelectorAll('[data-site]').forEach(el => el.addEventListener('click', async () => { state.settings.selectedSite = el.dataset.site; await savePreferences(); render(); }));
  document.querySelector('#rangeSelect').addEventListener('change', async e => { state.settings.selectedRange = e.target.value; await savePreferences(); render(); });
  document.querySelector('#shiftSelect').addEventListener('change', async e => { state.settings.selectedShift = e.target.value; await savePreferences(); render(); });
  document.querySelectorAll('[data-agency]').forEach(el => el.addEventListener('click', async () => { state.settings.selectedAgency = el.dataset.agency; await savePreferences(); render(); }));
  document.querySelector('#themeToggle').addEventListener('click', async () => { state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light'; await savePreferences(); render(); });
  document.querySelector('#menuButton').addEventListener('click', () => document.querySelector('.sidebar').classList.toggle('mobile-open'));
}

function bindView() {
  const creationForm = document.querySelector('#createAccount');
  if (creationForm) bindAccountForm(creationForm, async (data, status) => {
    const created = await request('accounts', 'POST', data);
    status.textContent = `${created.username} can sign in and access ${created.sites.join(', ')}.`;
  });
  const password = document.querySelector('#changePassword form');
  if (password) bindAccountForm(password, async (data, status) => {
    await changePassword(data);
    status.textContent = 'Password updated.';
  });
  if(view==='plan') bindPlan(state,persist,render,showToast,raw => {
    const latest = normalizeState({...raw, settings:state.settings});
    keepDrafts(state,latest);
    state = latest;
  });
  if(view==='clock') bindClock(state,persist,render,showToast);
  document.querySelectorAll('[data-import]').forEach(input => input.addEventListener('change', handleImport));
  document.querySelectorAll('.editable-cell input').forEach(input => input.addEventListener('change', handleOverride));
  document.querySelectorAll('.variance-note textarea').forEach(input => {
    const resize = () => {
      input.style.height = 'auto';
      input.style.height = (input.scrollHeight + 2) + 'px';
    };
    resize();
    input.addEventListener('input', resize);
    let lastValue = input.value;
    input.addEventListener('blur', event => {
      if (input.value === lastValue) return;
      lastValue = input.value;
      handleOverride(event);
    });
  });
  document.querySelector('#addIncident')?.addEventListener('click', () => { editingIncident = 'new'; render(); });
  document.querySelector('#closeIncident')?.addEventListener('click', () => { editingIncident = null; render(); });
  document.querySelectorAll('[data-edit-incident]').forEach(el => el.addEventListener('click', () => { editingIncident = el.dataset.editIncident; render(); }));
  document.querySelector('#incidentForm')?.addEventListener('submit', saveIncident);
  document.querySelector('#deleteIncident')?.addEventListener('click', deleteIncident);
  document.querySelector('#exportEventsJSON')?.addEventListener('click', () => {
    if (!state.incidents.length) return showToast('There are no saved operational events to export.');
    const file = new Blob([exportEventsJSON(state)], {type:'application/json'});
    downloadBlob(file, `LMS-operational-events-all-sites-${localDateStamp()}.json`);
    showToast(`Exported ${state.incidents.length} saved events across all sites.`, 'success');
  });
  document.querySelector('#exportSiteEvents')?.addEventListener('click', exportSiteEvents);
  document.querySelector('#exportIncidentAnalysis')?.addEventListener('click', exportIncidentAnalysis);
  document.querySelector('#downloadIncidentChart')?.addEventListener('click', downloadIncidentChart);
  document.querySelector('#downloadStaffTemplate')?.addEventListener('click', downloadStaffTemplate);
  document.querySelector('#exportBackup')?.addEventListener('click', exportBackup);
  document.querySelector('#importEvents')?.addEventListener('change', e => restoreBackup(e, true));
  document.querySelector('#restoreBackup')?.addEventListener('change', restoreBackup);
  document.querySelector('#resetData')?.addEventListener('click', resetData);
}

async function handleImport(event) {
  const file = event.target.files[0]; if (!file) return;
  const type = event.target.dataset.import;
  showToast(`Reading ${file.name}…`);
  try {
    const buffer = await file.arrayBuffer();
    if (type === 'weeklyStaff') {
      const rows = parseWeeklyStaffWorkbook(buffer);
      if (!rows.length) throw new Error('No weekly fixed-staff rows were found. Required columns are Week of, Site and Fixed Staff (or Name).');
      state.weeklyStaff = rows;
      state.imports.weeklyStaff = { name: file.name, at: new Date().toISOString() };
      showToast(`Imported ${rows.length} weekly fixed-staff records.`,'success');
    }
    await persist(); render();
  } catch (error) { console.error(error); showToast(error.message || 'The workbook could not be imported.','error'); }
  event.target.value = '';
}

async function handleOverride(event) {
  const input = event.target;
  const { day, shift, field } = input.dataset;
  const key = `${state.settings.selectedSite}|${day}|${shift}`;
  const isNote = input.tagName === 'TEXTAREA';
  const previous = state.overrides[key];
  const next = { ...previous, [field]: isNote ? input.value : Number(input.value) };
  state.overrides[key] = next;
  try {
    await persist();
    if (!isNote && input.isConnected) render();
    showToast(isNote ? 'Note saved.' : 'Daily adjustment saved.', 'success');
  } catch (error) {
    if (state.overrides[key] === next) {
      if (previous) state.overrides[key] = previous;
      else delete state.overrides[key];
    }
    showToast(error.message, 'error');
  }
}

async function saveIncident(event) {
  event.preventDefault(); const data = Object.fromEntries(new FormData(event.target));
  if (isTestName(data.person)) return showToast('Flow-X is reserved for testing.', 'error');
  const record = { ...data, hoursLost: Number(data.hoursLost || 0), site: state.settings.selectedSite };
  if (editingIncident && editingIncident !== 'new') {
    const index = state.incidents.findIndex(i => i.id === editingIncident); state.incidents[index] = { ...state.incidents[index], ...record };
  } else state.incidents.push({ ...record, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  try { await persist(); editingIncident = null; render(); showToast('Event saved.','success'); }
  catch (error) { showToast(error.message, 'error'); }
}

async function deleteIncident() {
  if (!confirm('Delete this event? This cannot be undone.')) return;
  state.incidents = state.incidents.filter(i => i.id !== editingIncident);
  try { await persist(); editingIncident = null; render(); showToast('Event deleted.'); }
  catch (error) { showToast(error.message, 'error'); }
}

function localDateStamp() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });
}

function appendSheet(workbook, name, rows, widths = []) {
  const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Message: 'No matching records' }]);
  if (widths.length) sheet['!cols'] = widths.map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, sheet, name);
}

function exportSiteEvents() {
  const site = state.settings.selectedSite;
  const agency = state.settings.selectedAgency;
  const rows = filteredIncidents(site).sort((a,b) => b.date.localeCompare(a.date)).map(i => ({
    Date: i.date, Site: i.site, Shift: i.shift || '', Category: i.type, Severity: i.severity, Status: i.status,
    Person: i.person || '', Agency: i.agency || '', 'Hours Lost': Number(i.hoursLost || 0), Details: i.details || ''
  }));
  const wb = XLSX.utils.book_new();
  appendSheet(wb, `${site} Events`, rows, [12,10,10,32,12,14,22,14,12,55]);
  const agencyPart = agency === 'All' ? 'all-agencies' : agency.toLowerCase();
  XLSX.writeFile(wb, `${site}-${agencyPart}-operational-events-${localDateStamp()}.xlsx`);
  showToast(`Downloaded ${rows.length} ${site} ${incidentAgencyLabel()} events.`, 'success');
}

function exportIncidentAnalysis() {
  const performance = incidentPerformance();
  const summary = performance.map(row => ({ Site: row.site, 'Total Events': row.total, 'Open Events': row.open, 'High/Critical': row.serious, 'Hours Lost': row.hoursLost }));
  const categories = SITES.map(site => ({ Site: site, ...Object.fromEntries(INCIDENT_TYPES.map(type => [type, filteredIncidents(site).filter(i => i.type === type).length])) }));
  const wb = XLSX.utils.book_new();
  appendSheet(wb, 'Site Performance', summary, [10,14,14,16,14]);
  appendSheet(wb, 'Category Analysis', categories, [10,...INCIDENT_TYPES.map(() => 24)]);
  const agencyPart = state.settings.selectedAgency === 'All' ? 'all-agencies' : state.settings.selectedAgency.toLowerCase();
  XLSX.writeFile(wb, `${agencyPart}-operational-issues-site-analysis-${localDateStamp()}.xlsx`);
  showToast(`Downloaded the ${incidentAgencyLabel()} site analysis.`, 'success');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadIncidentChart() {
  const rows = incidentPerformance();
  const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 720;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#07171b'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#e9f2ef'; ctx.font = 'bold 40px Segoe UI'; ctx.fillText('Operational issues by site', 70, 75);
  ctx.fillStyle = '#89a2a5'; ctx.font = '24px Segoe UI'; ctx.fillText(`${incidentAgencyLabel()} · ${localDateStamp()} · Lower is better`, 70, 115);
  const max = Math.max(1, ...rows.map(row => row.total));
  rows.forEach((row, index) => {
    const y = 205 + index * 145;
    ctx.fillStyle = '#e9f2ef'; ctx.font = 'bold 28px Segoe UI'; ctx.fillText(row.site, 70, y + 32);
    ctx.fillStyle = '#16363d'; ctx.fillRect(230, y, 760, 48);
    ctx.fillStyle = '#6ed6bc'; ctx.fillRect(230, y, row.total / max * 760, 48);
    ctx.fillStyle = '#e9f2ef'; ctx.font = 'bold 28px Segoe UI'; ctx.fillText(String(row.total), 1015, y + 34);
    ctx.fillStyle = '#89a2a5'; ctx.font = '20px Segoe UI'; ctx.fillText(`${row.open} open · ${row.serious} high/critical · ${fmt(row.hoursLost)} hours lost`, 230, y + 82);
  });
  const agencyPart = state.settings.selectedAgency === 'All' ? 'all-agencies' : state.settings.selectedAgency.toLowerCase();
  canvas.toBlob(blob => { if (blob) downloadBlob(blob, `${agencyPart}-operational-issues-site-chart-${localDateStamp()}.png`); }, 'image/png');
  showToast('Downloaded the site performance chart.', 'success');
}

function downloadStaffTemplate() {
  const wb = XLSX.utils.book_new();
  appendSheet(wb, 'Weekly Fixed Staff', [
    { 'Week of': localDateStamp(), Site: 'CAL01', Agency: 'Speedy', Shift: 'Day', 'Fixed Staff': 25, Name: '' },
    { 'Week of': localDateStamp(), Site: 'VAN01', Agency: 'Maverick', Shift: 'Night', 'Fixed Staff': 18, Name: '' },
    { 'Week of': localDateStamp(), Site: 'VAN02', Agency: 'DC', Shift: 'Swing', 'Fixed Staff': 12, Name: '' }
  ], [14,10,14,10,14,24]);
  XLSX.writeFile(wb, 'Weekly-Fixed-Staff-Template.xlsx');
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state,null,2)],{type:'application/json'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `staffing-evaluation-backup-${new Date().toLocaleDateString('en-CA',{timeZone:'America/Vancouver'})}.json`; a.click(); URL.revokeObjectURL(a.href);
}

function eventsImportButton() {
  return '<label class="secondary file-button">Import events JSON<input type="file" id="importEvents" accept=".json,application/json"></label>';
}

async function importEvents(data) {
  const { incidents, counts } = mergeEvents(state.incidents, data);
  if (!counts.size) return showToast('No new or changed operational events.');
  const preview = [...counts].map(([site, n]) => site + ' — ' + n.added + ' new, ' + n.updated + ' updated').join('\n');
  if (!confirm('Import operational events only?\n\n' + preview +
    '\n\nMatching IDs update existing events. No events will be deleted. Plans and other records stay unchanged.')) return;
  app.inert = true;
  try {
    await writeState({ ...state, incidents });
    state.incidents = incidents;
    render();
    showToast('Operational events imported. ' + preview, 'success');
  } finally {
    app.inert = false;
  }
}

async function restoreBackup(event, eventsOnly = false) {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  input.value = '';
  if (editingIncident) return showToast('Save or close the event editor before importing.', 'error');
  try {
    const next = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (eventsOnly) return await importEvents(next);
    if (!Array.isArray(next?.planningDays) || !Array.isArray(next.incidents)) {
      throw new Error('Choose a full LMS backup. To import events, open Operational events.');
    }
    const restored = normalizeState(next);
    try {
      checkLocked(state.planningDays, restored.planningDays, new Date(), online);
    } catch (error) {
      throw new Error(error.message + ' To restore events only, open Operational events.');
    }
    if (!confirm('Replace the entire workspace with this backup, including plans, events and clock reports? For events alone, cancel and open Operational events.')) return;
    if (online) restored.settings = state.settings;
    await writeState(restored);
    state = restored;
    render();
    showToast('Backup restored.', 'success');
  } catch (error) {
    showToast(error instanceof SyntaxError ? 'Invalid JSON. Check the file and try again.' : error.message, 'error');
  }
}

async function resetData() {
  if (!confirm('Clear all imported data, adjustments and events from this device?')) return;
  await clearState(); state = blankState(); render(); showToast('Local data cleared.');
}

const writeState = online ? saveSharedState : saveState;
const preferencesKey = () => `lms-online-preferences:${account.username}`;
async function savePreferences() {
  if (!online) return persist();
  try { sessionStorage.setItem(preferencesKey(), JSON.stringify(state.settings)); } catch {}
}
async function persist() { await writeState(state); }
function showToast(message, tone='') { const el=document.querySelector('#toast'); if(!el) return; el.textContent=message; el.className=`show ${tone}`; clearTimeout(showToast.timer); showToast.timer=setTimeout(()=>el.className='',3600); }

async function start() {
  let needsSchemaUpgrade = false;
  try {
    if (online) await requireAccount(app);
    const loaded = online ? await loadSharedState() : await loadState();
    if (online) {
      try { loaded.settings = JSON.parse(sessionStorage.getItem(preferencesKey())); } catch {}
    }
    needsSchemaUpgrade = Number(loaded.version || 0) < 4;
    state = normalizeState(loaded);
  } catch (error) { console.error(error); app.textContent=(online ? 'Unable to open online LMS. ' : 'Unable to load local data. Close LMS and check the data folder before reopening. ')+error.message; return; }
  if (!online && !globalThis.staffingDesktop && !state.planningDays.length && (needsSchemaUpgrade || (!state.imports.planning && !Object.values(state.imports.timesheets || {}).some(Boolean)))) {
    try {
      const seed = globalThis.__STAFFING_SEED__ || await fetch('./seed-data.json').then(response => response.ok ? response.json() : null);
      if (seed) {
        state = normalizeState({
          ...state,
          ...seed,
          incidents: state.incidents,
          overrides: state.overrides,
          settings: state.settings
        });
        await persist();
      }
    } catch (error) { console.warn('Seed data was not loaded', error); }
  }
  render();
  if (!online && 'serviceWorker' in navigator && !location.protocol.startsWith('file')) navigator.serviceWorker.register('/sw.js').catch(console.error);
}

function normalizeState(raw = {}) {
  const base = blankState();
  const legacyTimesheet = raw.imports?.timesheet || null;
  const settings = { ...base.settings, ...(raw.settings || {}) };
  const imports = { ...base.imports, ...(raw.imports || {}), timesheets: { ...base.imports.timesheets, ...(raw.imports?.timesheets || {}) } };
  if (legacyTimesheet && !Object.values(imports.timesheets).some(Boolean)) imports.timesheets.CAL01 = legacyTimesheet;
  const planningDays = (raw.planningDays || []).map(row => ({ ...row, shift: row.shift || (row.shifts?.length === 1 ? row.shifts[0] : 'Unspecified') }));
  const actualDays = (raw.actualDays || []).map(row => ({ ...row, shift: row.shift || 'Unspecified' }));
  const attendance = (raw.attendance || []).map(row => ({ ...row, shift: row.shift || 'Unspecified', agency: normalizeAgency(row.agency) }));
  const weeklyStaff = Array.isArray(raw.weeklyStaff) ? raw.weeklyStaff : [];
  return { ...base, ...raw, version: 4, planningDays, actualDays, attendance, weeklyStaff, settings, imports };
}

start();








