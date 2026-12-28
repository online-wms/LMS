import {it, expect} from 'vitest'
import {agencyList,agencyName,siteClock,workforce} from '../src/agencies.js'
import {isTestName} from '../src/exclusions.js'
import {clockView} from '../src/clockView.js'
import {matchesIncidentFilters,combineDaily} from '../src/parsers.js'
import {prepare} from '../src/attendance.js'
import {pinRequired} from '../src/supervisor.js'

const date='2026-12-07'
const person=(id,name,dept='DC')=>({id,name,dept,days:{[date]:[480,720,750,960]},include:true,edits:{},approvals:{}})
it('excludes exact Flow-X variants, not longer names',()=>{
  for(const name of ['FlowX','Flow-X','FLOW X',' flow‑x ']){
    expect(isTestName(name)).toBe(true)
    expect(agencyName(name)).toBe('')
    expect(matchesIncidentFilters({agency:name})).toBe(false)
    expect(matchesIncidentFilters({person:name})).toBe(false)
  }
  expect(isTestName('Flow-X Logistics')).toBe(false)
})
it('skips saved test records without shifting real agency indices or deleting PINs',()=>{
  const db={agencies:['Speedy','Flow-X','DC'],index:1,pin:{hash:'preserved'},reports:{
    1:{people:[person(5,'Dummy','Flow-X')]},
    2:{week:date,weeks:[date],dept:'DC',file:'old.xls',people:[person(1,'FlowX'),person(2,'Valid'),person(3,'Test','Flow-X')]}
  },history:{2:[person(4,'Flow-X')]}}
  const state={clocks:{CAL01:db},settings:{selectedSite:'CAL01'}}
  expect(siteClock(state,'CAL01').index).toBe(0)
  db.index=2
  expect(agencyList(state)).not.toContain('Flow-X')
  expect([...prepare(db,'DC').index.keys()]).toEqual([2].map(String))
  expect(pinRequired).toBe(false)
  const html=clockView(state,String)
  expect(html).not.toMatch(/Flow-?X|supervisor PIN/i)
  expect(html).toContain('1 of 1 selected · 7.50 h')
  expect(db.pin.hash).toBe('preserved')
  expect(workforce(state).attendance.map(p=>p.name)).toEqual(['Valid'])
})
it('recomputes legacy hours, staffing and planning counts without the test account',()=>{
  const day={date,site:'CAL01',shift:'Day'}
  const state={attendance:['FlowX','Valid'].map(name=>({...day,name,agency:'Speedy',hours:7})),actualDays:[{...day,actualHours:14,actualStaff:2}]}
  const actual=workforce(state).actualDays
  expect(actual[0]).toMatchObject({actualStaff:1,actualHours:7})
  expect(combineDaily([{...day,plannedStaff:2,plannedNames:['Flow X','Valid']}],actual)[0].plannedStaff).toBe(1)
  expect(state.actualDays[0].actualHours).toBe(14)
})
