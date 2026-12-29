import {it,expect} from 'vitest'
import {agencyList,detectAgencies,siteClock,workforce,changeAgency} from '../src/agencies.js'
import {clockView} from '../src/clockView.js'
import {matchesIncidentFilters,normalizeAgency} from '../src/parsers.js'

const date='2026-12-07'
it('reuses learned agency names in clock reports and site and shared filters without moving existing reports',()=>{
  const state={settings:{selectedSite:'CAL01'},learnedAgencies:{CAL01:['North West','NORTH WEST']}}
  const db=siteClock(state,'CAL01')
  expect(db.agencies).toEqual(['Speedy','Maverick','DC','North West'])
  expect(clockView(state,String)).toContain('value="North West"')
  expect(agencyList(state,'CAL01')).toContain('North West')
  expect(agencyList(state)).toContain('North West')
  expect(agencyList(state,'VAN02')).not.toContain('North West')
})
const person=(dept,id='1')=>({name:'Person '+id,id,dept,include:true,edits:{},approvals:{},days:{[date]:[480,720,750,960],'2026-12-08':[481]}})
const report=(...people)=>({people,week:date,weeks:[date],dept:people[0].dept,from:date,to:'2026-12-08'})
it('retires and restores an agency without reindexing reports or losing paid hours',()=>{
  const site='CAL01',state={settings:{selectedSite:site},learnedAgencies:{CAL01:['Example']}}
  const db=siteClock(state,site)
  db.index=3
  db.reports[3]=report(person('Example'))
  const before=workforce(state).attendance
  expect(before.length).toBeGreaterThan(0)
  const saved=structuredClone(db.reports)
  changeAgency(state,site,'Example',true)
  expect(agencyList(state)).not.toContain('Example')
  expect(clockView(state,String)).not.toContain('value="Example"')
  expect(workforce(state).attendance).toEqual(before)
  changeAgency(state,'VAN01','Example')
  expect(agencyList(state)).toContain('Example')
  expect(agencyList(state,site)).not.toContain('Example')
  changeAgency(state,site,'example')
  expect(db.index).toBe(3)
  expect(db.reports).toEqual(saved)
  expect(db.agencies).toHaveLength(4)
})
it('allows the last active agency to be removed and a default to be restored',()=>{
  const state={settings:{selectedSite:'CAL01'}}
  for(const a of agencyList(state,'CAL01')) changeAgency(state,'CAL01',a,true)
  const html=clockView(state,String)
  expect(html).toContain('No active agencies')
  expect(html).toMatch(/\+ New agency<\/option>\s*<option[^>]*>Delete agency/)
  changeAgency(state,'CAL01','D.C.')
  expect(agencyList(state,'CAL01')).toEqual(['DC'])
})
it('retains saved indices while registering DC and normalizes variants',()=>{
  const state={clocks:{CAL01:{agencies:['Speedy','Maverick','Example'],index:2,reports:{}}}}
  const db=siteClock(state,'CAL01')
  expect(db.agencies[db.index]).toBe('Example')
  expect(db.agencies).toContain('DC')
  expect(normalizeAgency('D.C.')).toBe('DC')
  expect(matchesIncidentFilters({agency:'dc'},{agency:'DC'})).toBe(true)
})
it('detects unique departments per site while preserving manual assignments and existing reports',()=>{
  const state={},db=siteClock(state,'CAL01')
  const r=report(person('DC'),person('North & West','2'),person(' north  & west ','3'),person('Company','4'),person('(blank)','5'))
  expect(detectAgencies(db,r)).toEqual(['North & West'])
  expect(db.reports[3].people.map(p=>p.id)).toEqual(['2','3'])
  db.reports[3].people[0].name='Reviewed'
  expect(detectAgencies(db,r)).toEqual([])
  expect(db.reports[3].people[0].name).toBe('Reviewed')
  expect(agencyList(state,'VAN01')).not.toContain('North & West')
  expect(agencyList(state)).toContain('North & West')
  expect(agencyList(state)).not.toContain('Company')
})
it('honors the site detection switch',()=>{
  const db=siteClock({},'CAL01')
  db.autoAgencies=false
  expect(detectAgencies(db,report(person('Example')))).toEqual([])
  expect(db.agencies).not.toContain('Example')
})
it('filters unresolved shifts without changing selected hours or associates',()=>{
  const state={settings:{selectedSite:'CAL01'}}
  const db=siteClock(state,'CAL01')
  const r=db.reports[0]=report(person('Speedy'),person('Speedy','2'))
  r.people[1].edits['2026-12-08']=[]
  const full=clockView(state,String)
  r.reviewOnly=true
  const filtered=clockView(state,String)
  expect(full).toContain('2 of 2 selected · 15.00 h')
  expect(filtered).toContain('2 of 2 selected · 15.00 h')
  expect(filtered.match(/tr data-person/g)).toHaveLength(1)
  expect(filtered).not.toContain('ID 2</label>')
  r.people[0].edits['2026-12-08']=[]
  expect(clockView(state,String)).toContain('No shifts need review')
})
it('merges paid clock hours with other agencies without mutating old timesheets',()=>{
  const state={attendance:[{site:'CAL01',name:'Old',date,agency:'DC',shift:'Day',hours:9},{site:'CAL01',name:'Other',date,agency:'Speedy',shift:'Day',hours:6}]}
  const db=siteClock(state,'CAL01')
  db.reports[2]=report(person('DC'))
  const before=JSON.stringify(state)
  const work=workforce(state)
  expect(work.attendance).toHaveLength(2)
  expect(work.actualDays).toHaveLength(1)
  expect(work.actualDays[0]).toMatchObject({actualHours:13.5,actualStaff:2})
  expect(JSON.stringify(state)).toBe(before)
})
