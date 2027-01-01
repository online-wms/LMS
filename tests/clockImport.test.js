import {it,expect} from 'vitest'
import * as X from 'xlsx'
import {plus,readClock} from '../src/clock.js'
import {stageClockReports} from '../src/clockImport.js'
import {workforce} from '../src/agencies.js'
import {exportWeek} from '../src/timesheet.js'

const full='08:0012:0012:3016:30'
const empty=()=>({agencies:['Speedy'],index:0,reports:{}})
function report(from,cells=[full],dept='Speedy',id='1'){
  const b=X.utils.book_new(), header=[]
  header[0]='ID:';header[2]=id;header[10]='Worker';header[20]=dept
  const range=cells.length===1?from:from+' ~ '+plus(from,cells.length-1)
  const rows=[['Att. Time',range],cells.map((_,i)=>+plus(from,i).slice(-2)),header,cells]
  X.utils.book_append_sheet(b,X.utils.aoa_to_sheet(rows),'Attendance Record Report')
  return readClock(X.write(b,{type:'array',bookType:'xlsx'}))
}
it.each(['2026-12-28','2025-06-02','2028-02-28'])('assembles a complete week beginning %s from late and overlapping reports',monday=>{
  const db=stageClockReports(empty(),[report(plus(monday,2)),report(monday,[full,full])]).staged
  const p=db.reports[0].people[0]
  p.edits[monday]=[480,960]
  p.approvals[monday]={name:'Reviewer'}
  const {staged,conflicts}=stageClockReports(db,[report(monday,['',full,full,full,full,full,full])])
  expect(conflicts).toEqual([])
  const r=staged.reports[0]
  expect(r.weeks).toEqual([monday])
  expect(r.people).toHaveLength(1)
  expect(Object.keys(r.people[0].days)).toHaveLength(7)
  expect(r.people[0].approvals).toEqual(p.approvals)
  expect(r.people[0].edits).toEqual(p.edits)
  expect(workforce({clocks:{CAL01:staged}}).attendance).toHaveLength(7)
  expect(exportWeek('CAL01','Speedy',monday,r.people).byteLength).toBeGreaterThan(0)
})
it('keeps weeks, agencies and people separate and stages conflicts before commit',()=>{
  const db=stageClockReports(empty(),[report('2027-05-03'),report('2027-04-05'),report('2027-04-06',[full],'Speedy','2')]).staged
  const {staged,conflicts}=stageClockReports(db,[report('2027-04-05',['09:00']),report('2027-04-05',[full],'New Agency')])
  expect(conflicts).toHaveLength(1)
  expect(db.reports[0].people[0].days['2027-04-05'][0]).toBe(480)
  expect(staged.reports[0].people[0].days['2027-04-05']).toEqual([540])
  expect(staged.reports[0].people).toHaveLength(2)
  expect(staged.reports[0].weeks).toEqual(['2027-04-05','2027-05-03'])
  expect(staged.reports[1].people[0].days['2027-04-05'][0]).toBe(480)
})
it('regroups overnight punches across daily files and week boundaries',()=>{
  const {staged}=stageClockReports(empty(),[report('2027-01-04',['06:00']),report('2027-01-03',['22:00'])])
  expect(staged.reports[0].people[0].days).toEqual({'2027-01-03':[1320,1800]})
})

it('keeps verified periods on duplicate uploads and reopens only changed periods',()=>{
  const db=stageClockReports(empty(),[report('2027-05-03')]).staged
  db.confirmed={0:{'2027-04':['1'],'2027-05':['1'],'2027-05-03_2027-05-09':['1']}}
  const same=stageClockReports(db,[report('2027-05-03')])
  expect(same.staged.confirmed).toEqual(db.confirmed)
  const changed=stageClockReports(db,[report('2027-05-03',['09:00'])])
  expect(changed.staged.confirmed[0]).toEqual({'2027-04':['1']})
})
