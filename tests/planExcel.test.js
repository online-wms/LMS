import {expect,test} from 'vitest'
import {newPlan} from '../src/plan.js'
import {planExcel} from '../src/planExcel.js'
import {read,CFB} from 'xlsx/xlsx.mjs'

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
  expect([s.K4.v,s.K5.v,s.L4.w,s.L5.w]).toEqual(['AAA','BBB','8:00','9:00'])
  expect([s.N4.v,s.O4.v,s.P4.v]).toEqual(['Site','Admin','Legacy note'])
  expect(s.K4.s.fgColor.rgb).toBe('FFFF00')
  expect(s.H25.v).toBe(2)
  expect(s.H25.f).toBe('SUM(H4:H23)')
  expect(s.J6.f).toBe('H6-N(I6)')
  expect(s['!merges']).toContainEqual({s:{c:7,r:3},e:{c:7,r:4}})
})
