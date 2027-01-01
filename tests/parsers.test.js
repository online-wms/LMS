import { describe, expect, test } from 'vitest';
import * as XLSX from 'xlsx';
import { combineDaily, matchesIncidentFilters, paidHours, parsePlanningWorkbook, parseTimesheetWorkbook, parseWeeklyStaffWorkbook, shiftFromStart, turnoverByWeek } from '../src/parsers.js';

function workbookBuffer(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, data] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), name);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

describe('paid hours', () => {
  test('supports overnight shifts and excess breaks', () => {
    expect(paidHours('20:00', '06:00', 30)).toBeCloseTo(10);
    expect(paidHours('08:00', '18:00', 60)).toBeCloseTo(9.5);
  });
  test('separates day and night from start time', () => {
    expect(shiftFromStart('08:00')).toBe('Day');
    expect(shiftFromStart('20:00')).toBe('Night');
  });
});

test('planning parser reads all three site sheets and calculates volume / UPH', () => {
  const plan = [
    [null, '11/12 Day - 2 Associates'],
    [null, 'Account', 'Process', 'Unit', 'UPH', 'Volume', 'Hours', 'Actual', 'Gap', 'Name', 'Notes'],
    [null, 'FX105', 'Picking', 'PCS', 50, 500, null, null, null, 'Ana 08:00AM\nBo 08:00AM', ''],
  ];
  const buffer = workbookBuffer({ 'CAL01 Shift Plan': plan, 'VAN01 Shift Plan': plan, 'VAN02 Shift Plan': plan, 'Labor Pool': [['Name','Warehouse'],['Ana','CAL01']] });
  const result = parsePlanningWorkbook(buffer, new Date(2026,10,12));
  expect(result.planningDays).toHaveLength(3);
  expect(result.planningDays[0].plannedHours).toBe(10);
  expect(result.planningDays[0].plannedStaff).toBe(2);
  expect(result.planningDays[0].shift).toBe('Day');
  expect(result.employees[0].name).toBe('Ana');
});

test('timesheet parser builds daily hours and staff', () => {
  const header = ['Warehouse','Agency','First & Last Name','Position','DOUBLE CHECK','APPROVAL','Monday Start Time','Break Minutes','Monday End Time','Monday Paid Hours'];
  const buffer = workbookBuffer({ '2 November - 8 November': [header,['CAL01','Speedy','Ana','GL',null,null,'08:00',30,'18:00',null],['CAL01','Speedy','Bo','GL',null,null,'20:00',30,'06:00',null]] });
  const result = parseTimesheetWorkbook(buffer, new Date(2026,10,12), 'CAL01');
  expect(result.actualDays).toHaveLength(2);
  expect(result.actualDays.find(row => row.shift === 'Day').actualHours).toBe(10);
  expect(result.actualDays.find(row => row.shift === 'Night').actualHours).toBe(10);
  expect(result.attendance.every(row => row.agency === 'Speedy')).toBe(true);
});

test('daily combination applies overrides and turnover counts exits before latest date', () => {
  const days = combineDaily([{site:'CAL01',date:'2026-11-02',shift:'Day',plannedHours:8,plannedStaff:1}], [{site:'CAL01',date:'2026-11-02',shift:'Day',actualHours:10,actualStaff:1}], {'CAL01|2026-11-02|Day':{plannedHours:9}});
  expect(days[0].hourGap).toBe(1);
  const turnover = turnoverByWeek([
    {site:'CAL01',name:'Ana',date:'2026-11-02'},
    {site:'CAL01',name:'Bo',date:'2026-11-02'},
    {site:'CAL01',name:'Bo',date:'2026-11-09'}
  ]);
  expect(turnover.find(x => x.week === '2026-11-02').exits).toBe(1);
});

test('weekly fixed staff parser accepts aggregate counts and employee rows', () => {
  const buffer = workbookBuffer({ Weekly: [
    ['Week of','Site','Agency','Shift','Fixed Staff','Name'],
    ['2026-11-02','CAL01','Speedy','Day',12,null],
    ['2026-11-02','VAN01','Maverick','Night',null,'Ana'],
    ['2026-11-02','VAN01','Maverick','Night',null,'Bo']
  ] });
  const rows = parseWeeklyStaffWorkbook(buffer);
  expect(rows.find(row => row.site === 'CAL01').fixedStaff).toBe(12);
  expect(rows.find(row => row.site === 'VAN01').fixedStaff).toBe(2);
  expect(rows.every(row => row.week === '2026-11-02')).toBe(true);
});

test('operational events can be filtered by site, agency and shift', () => {
  const filters = { site: 'CAL01', agency: 'Maverick', shift: 'Day' };
  expect(matchesIncidentFilters({ site: 'CAL01', agency: 'Maverick', shift: 'Day' }, filters)).toBe(true);
  expect(matchesIncidentFilters({ site: 'VAN01', agency: 'Maverick', shift: 'Day' }, filters)).toBe(false);
  expect(matchesIncidentFilters({ site: 'CAL01', agency: 'Speedy', shift: 'Day' }, filters)).toBe(false);
  expect(matchesIncidentFilters({ site: 'CAL01', agency: 'Maverick', shift: 'Night' }, filters)).toBe(false);
  expect(matchesIncidentFilters({ site: 'CAL01', agency: 'MAVERICK STAFFING' }, { ...filters, shift: 'All' })).toBe(true);
});

test('plan imports accept merged associate rows and count unique names per shift',()=>{
  const plan=[
    ['11/12 Day - 3 Associates'],
    ['Function','Process','UPH','Volume','Assicuates'],
    ['IB','Offload',2,8,'Ann Li'],
    [null,null,null,null,'Bo'],
    ['OB','Picking',2,4,'ANN LI']
  ]
  const result=parsePlanningWorkbook(workbookBuffer({'CAL01 Shift Plan':plan}),new Date(2026,10,12))
  expect(result.planningDays[0]).toMatchObject({plannedStaff:2,plannedHours:6,plannedNames:['Ann Li','Bo']})
})
