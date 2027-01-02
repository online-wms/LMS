import {it,expect} from 'vitest'
import * as X from 'xlsx'
import {readClock,shift,corrected} from '../src/clock.js'
import {calculate,regroup,indexPolicy} from '../src/policy.js'
import {period} from '../src/attendance.js'
import {exportWeek} from '../src/timesheet.js'

const date='2026-12-01',week='2026-11-30'
it('groups consecutive swing shifts before classifying each new start',()=>{
  const p={days:{'2026-12-09':[1023],'2026-12-10':[100,128,401,1023,1287,1316],'2026-12-11':[369,1018]},edits:{},approvals:{}}
  regroup(p)
  expect(p.days['2026-12-09']).toEqual([1023,1540,1568,1841])
  expect(p.days['2026-12-10']).toEqual([1023,1287,1316,1809])
  expect(shift(p,'2026-12-10').type).toBe('Swing')
})
it('escalates within a category and resets at the next calendar month',()=>{
  const p={days:{},edits:{},approvals:{}}
  for(const d of ['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2027-01-01']) p.days[d]=[541,720,750,1020]
  indexPolicy([p])
  expect(Object.values(p.levels)).toEqual(['A','D','E','F','A'])
  expect(shift(p,'2026-12-02').hours).toBeCloseTo((1020-541-30)/60)
  expect(period('2026-12-29','Biweekly').to).toBe('2027-01-10')
  expect(period('2028-02-15','Monthly').to).toBe('2028-02-29')
})
function example(){
  const b=X.utils.book_new()
  const header=[]
  header[0]='ID:';header[2]='1114';header[10]='A & B';header[20]='Company'
  X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([['Attendance'],[],['Att. Time','','2026-12-01 ~ 2026-12-02'],[1,2],header,['08:0112:2012:4918:50','07:57']]),'Attendance Record Report')
  return readClock(X.write(b,{type:'array',bookType:'xls'})).people[0]
}
function reopen(people){
  const b=X.read(exportWeek('CAL01','Speedy',week,people),{type:'array',cellStyles:true})
  return b.Sheets['30 November - 6 December']
}
it('classifies lateness without rounding pay',()=>{
  const p={schedule:{[date]:{start:540,type:'Day'}}}
  expect([540,541,554,555,569,570,599,600].map(t=>calculate(p,date,[t]).start)).toEqual([540,541,554,555,569,570,599,600])
  expect([540,541,554,555,569,570,599,600].map(t=>calculate(p,date,[t]).code)).toEqual(['','A','A','B','B','C','C','D'])
})
it('requires review of missing punches and duplicates',()=>{
  const p=example()
  expect(()=>reopen([p])).toThrow(/Review/)
  expect(()=>corrected('08:00 08:00')).toThrow()
  expect(()=>corrected('08:00')).toThrow()
})
it('exports template and applies one exception only',()=>{
  const p=example()
  p.edits['2026-12-02']=[]
  const s=reopen([p])
  expect([s.A2.v,s.B2.v,s.C2.v,s.K2.w,s.L2.v,s.M2.w,s.N2.w,s.AI30.w]).toEqual(['CAL01','Speedy','A & B','08:01',29,'18:50','10.33','10.33'])
  expect(s.A28.v).toBe('OFFLOADING')
  expect(s.AI30.f).toBe('SUM(AI2:AI29)')
  p.approvals[date]={name:'Test'}
  indexPolicy([p])
  expect(reopen([p]).K2.w).toBe('08:01')
  expect(shift(p,date).hours).toBeCloseTo(10+20/60)
})
it('expands beyond 26 associates and handles overnight breaks',()=>{
  const p=example()
  p.edits[date]=corrected('22:00 01:00 01:30 06:00')
  p.schedule={[date]:{type:'Night',start:1320}}
  indexPolicy([p])
  p.edits['2026-12-02']=[]
  const s=reopen(Array(30).fill(p))
  expect(s.N31.v).toBe(7.5)
  expect(s.AI34.v).toBe(225)
  expect(s.A32.v).toBe('OFFLOADING')
})
it('exports a marked draft while keeping final export blocked',()=>{
  const p=example()
  const bytes=exportWeek('CAL01','Speedy',week,[p],{draft:true})
  const s=X.read(bytes,{type:'array'}).Sheets['30 November - 6 December']
  expect(s.AI1.v).toContain('DRAFT')
  expect(s.R2.v).toBe('Review')
  expect(s.AJ2.v).toContain('2026-12-02 · 07:57')
  expect(s.AI30.w).toBe('10.33')
  expect(s.AJ30.v).toContain('DRAFT')
  expect(()=>reopen([p])).toThrow(/Review/)
})
import {clockView} from '../src/clockView.js'
it('allows draft download with unresolved shifts and switches to final after review',()=>{
  const person={...example(),include:true}
  const report={people:[person],dept:'Company',week,weeks:[week]}
  const state={settings:{selectedSite:'CAL01'},clocks:{CAL01:{agencies:['Speedy'],index:0,reports:{0:report}}}}
  const button=()=>clockView(state,String).match(/<button id="download".*?<\/button>/)[0]
  expect(button()).toContain('Export Draft Timesheet')
  expect(button()).not.toContain('disabled')
  person.edits['2026-12-02']=[]
  expect(button()).toContain('Export Final Timesheet')
  person.include=false
  expect(button()).toContain('disabled')
})
it('keeps a paid SoS override separate from the original shift and attendance policy',()=>{
  const p=example()
  p.edits['2026-12-02']=[]
  p.schedule={[date]:{start:480,paidStart:495}}
  expect(shift(p,date)).toMatchObject({start:495,manual:true,code:'A',rest:29,end:1130})
  expect(p.days[date][0]).toBe(481)
  expect(reopen([p]).N2.w).toBe('10.10')
  delete p.schedule[date].paidStart
  expect(shift(p,date).start).toBe(481)
})
it('supports a paid start after midnight on an overnight shift',()=>{
  const p=example()
  p.edits[date]=corrected('23:50 02:00 02:30 06:00')
  p.edits['2026-12-02']=[]
  p.schedule={[date]:{start:1430,paidStart:1455}}
  indexPolicy([p])
  const sheet=reopen([p])
  expect(sheet.K2.v).toBeCloseTo(15/1440)
  expect(sheet.N2.v).toBeCloseTo(5.25)
})
import {stats} from '../src/attendance.js'
import {warningLetter} from '../src/warning.js'
it('counts the whole month across imports and resets at midnight on the first',()=>{
  const person=days=>({name:'A <Test>',id:'4',include:true,days,edits:{},approvals:{}})
  const a=[541,720,750,1020]
  const history=person({'2028-01-01':a,'2028-01-02':[541],'2028-01-04':a})
  history.approvals['2028-01-04']={name:'Supervisor'}
  const current=person({'2028-01-31':a,'2028-02-01':a,'2028-02-29':a,'2028-03-01':a})
  const index=indexPolicy([history,current])
  expect(Object.values(current.levels)).toEqual(['D','A','D','A'])
  const row=stats(index,'2028-02-01','2028-02-29')[0]
  expect(row.hours).toBe('14.97')
  const letter=warningLetter(row.codes[1],'CAL01','A & B')
  expect(letter).toContain('2028-02-01 through 2028-02-29')
  expect(letter).toContain('First written warning')
  expect(letter).toContain('A &lt;Test&gt;')
})
it('uses consecutive verified calendar months for incentive suggestions',()=>{
  const p={id:'1',include:true,days:{},edits:{},approvals:{}}
  const confirmed={}
  for(const m of ['2027-12','2028-01','2028-02']){
    p.days[m+'-01']=[540,720,750,1020]
    confirmed[m]=['1']
  }
  const index=indexPolicy([p])
  const bonus=end=>stats(index,'2027-12-01',end,confirmed)[0].bonus
  expect(['2027-12-31','2028-01-31','2028-02-28','2028-02-29'].map(bonus)).toEqual([2,4,0,6])
  delete confirmed['2028-01']
  expect(bonus('2028-02-29')).toBe(2)
})
it('keeps category D pay and Excel formulas intact and distinguishes confirmed absences',()=>{
  const p=example()
  p.include=true
  p.edits[date]=[600,720,750,1080]
  p.edits['2026-12-02']=[]
  p.schedule={[date]:{start:540},'2026-12-02':{status:'No call / no show'}}
  const index=indexPolicy([p])
  const sheet=reopen([p])
  expect(sheet.N2.v).toBe(7.5)
  expect(sheet.N2.f).not.toContain('-4')
  expect(stats(index,date,'2026-12-31')[0].codes.map(x=>x.policy.code)).toEqual(['D','E'])
  p.approvals['2026-12-02']={name:'Manager'}
  expect(stats(indexPolicy([p]),date,'2026-12-31')[0].codes).toHaveLength(1)
})
