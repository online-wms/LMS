import {expect,test} from 'vitest'
import {newPlan,savePlan} from '../src/plan.js'
import {planExcel} from '../src/planExcel.js'
import {read,CFB} from 'xlsx/xlsx.mjs'

test('new plans use the revised standards and note columns while old plans retain their rows',()=>{
  const state={planningDays:[]}
  const rows=newPlan()
  Object.assign(rows[5],{volume:300,siteNotes:'Site',admin:'Admin'})
  savePlan(state,'CAL01','2099-01-01','Day',rows,'09:00')
  const plan=state.planningDays[0]
  expect(plan.planVersion).toBe(2)
  expect(plan.plannedHours).toBe(15)
  expect(rows[15].unit).toBe('Pallet')
  const sheet=read(planExcel(plan),{type:'array'}).Sheets['Shift Plan']
  expect([sheet.M3.v,sheet.N3.v,sheet.M9.v,sheet.N9.v]).toEqual(['Notes (By Site)','Admin Notes','Site','Admin'])
  expect(sheet.O3).toBeUndefined()
  const oldTasks=structuredClone(rows)
  Object.assign(oldTasks[5],{unit:'Container / Trailer',uph:0.5,notes:'Original'})
  state.planningDays=[{...plan,planVersion:1,tasks:oldTasks}]
  savePlan(state,'CAL01','2099-01-01','Day',oldTasks,'09:00')
  const previous=state.planningDays[0]
  expect(previous.planVersion).toBe(1)
  expect(previous.plannedHours).toBe(600)
  const oldSheet=read(planExcel(previous),{type:'array'}).Sheets['Shift Plan']
  expect([oldSheet.M3.v,oldSheet.P9.v]).toEqual(['EoS','Original'])
})

test('Excel export preserves bilingual names, inputs, live formulas and protection',()=>{
  const tasks=newPlan()
  Object.assign(tasks[0],{volume:10,actual:3.5,notes:'=text only'})
  Object.assign(tasks[16],{process:'FX102 · Lecang · 乐歌',unit:'Boxes',uph:3,volume:6})
  const bytes=planExcel({site:'VAN02',shift:'Swing',startTime:'14:30',date:'2027-02-01',tasks})
  const sheet=read(bytes,{type:'array',cellStyles:true}).Sheets['Shift Plan']
  expect(sheet.B1.v).toContain('Swing')
  expect(sheet.C20.v).toContain('乐歌')
  expect(sheet.K4.f).toBeUndefined()
  expect(sheet.J4.v).toBe(16.5)
  expect(sheet.H24.v).toBe(22)
  expect(sheet.H25.f).toBe('ROUND(H24/8*1.2,0)')
  expect(sheet.H25.v).toBe(3)
  const xml=new TextDecoder().decode(CFB.find(CFB.read(new Uint8Array(bytes),{type:'array'}),'sheet1.xml').content)
  expect(xml).toContain('sheetProtection')
  expect(xml).toContain('r="G4" s="3"')
})


test('multiple start times share one process without duplicating hours or notes',()=>{
  const tasks=newPlan()
  Object.assign(tasks[0],{volume:1,actual:2,notes:'Legacy note',siteNotes:'Site',admin:'Admin',
    assignments:[{name:'AAA',sos:'08:00'},{name:'BBB',sos:'09:00'}]})
  const bytes=planExcel({site:'CAL01',shift:'Day',date:'2032-04-01',startTime:'08:00',tasks})
  const s=read(bytes,{type:'array',cellStyles:true}).Sheets['Shift Plan']
  expect([s.K4.v,s.K5.v,s.L4.w,s.L5.w]).toEqual(['AAA','BBB','08:00','09:00'])
  expect([s.N4.v,s.O4.v,s.P4.v]).toEqual(['Site','Admin','Legacy note'])
  expect(s.K4.s.fgColor.rgb).toBe('FFFF00')
  expect(s.H25.v).toBe(2)
  expect(s.H25.f).toBe('SUM(H4:H23)')
  expect(s.J6.f).toBe('H6-N(I6)')
  expect(s['!merges']).toContainEqual({s:{c:7,r:3},e:{c:7,r:4}})
})

test('grouped functions keep assignment rows and separate required and assigned counts',()=>{
  const tasks=newPlan()
  tasks[0].volume=10
  tasks[0].assignments=[{name:'Ann',sos:'00:00'}]
  tasks[1].assignments=[{name:'ANN',sos:'14:15'}]
  const sheet=read(planExcel({site:'CAL01',date:'2099-01-01',startTime:'00:00',tasks,planVersion:2}),{type:'array',cellStyles:true}).Sheets['Shift Plan']
  expect(sheet['!merges']).toContainEqual({s:{c:1,r:3},e:{c:1,r:8}})
  expect([sheet.L4.w,sheet.L5.w]).toEqual(['00:00','14:15'])
  expect([sheet.H25.v,sheet.H26.v,sheet.R4.v,sheet.R5.v]).toEqual([3,1,1,0])
  expect(sheet['!cols'][16].hidden).toBe(true)
})
