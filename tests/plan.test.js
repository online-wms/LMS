import {test,expect} from 'vitest'
import {newPlan,calculate,savePlan,verifyPlanPin} from '../src/plan.js'
import {combineDaily} from '../src/parsers.js'
import customers from '../src/customers.json'

test('site directories and standards are independent',()=>{
  expect(Object.values(customers).map(c=>c.length)).toEqual([11,17,14])
  expect(customers.VAN02.at(-1)[0]).toBe('XYMY0024')
  const rows=newPlan()
  expect(rows[4]).toMatchObject({process:'Putaway - DJI',unit:'Pallet',uph:20})
  rows[0].uph=3
  expect(newPlan()[0].uph).toBe(.5)
  expect(calculate(newPlan())).toMatchObject({hours:0,staff:0,gap:0,error:''})
})
test('worksheet math uses unrounded hours and handles empty rows',()=>{
  const rows=newPlan()
  Object.assign(rows[2],{volume:10,actual:8})
  Object.assign(rows[17],{process:'IC Training',volume:2,actual:15})
  const result=calculate(rows)
  expect(result.hours).toBeCloseTo(10/1.3+2/.12)
  expect(result.gap).toBeCloseTo(result.hours-23)
  expect(result.staff).toBe(4)
  expect(result.lines[2].gap.toFixed(1)).toBe('-0.3')
  expect(result.lines[16]).toBeNull()
  rows[2].uph=0
  expect(calculate(rows).error).toContain('UPH')

})
test('invalid PIN rejected',async()=>expect(await verifyPlanPin('wrong')).toBe(false))
test('revising one plan preserves other shifts and paid time',()=>{
  const state={planningDays:[]},rows=newPlan(),date='2099-12-22'
  rows[0].volume=8
  for(const shift of ['Night','Day']) savePlan(state,'CAL01',date,shift,rows,'09:00')
  rows[0].volume=2
  savePlan(state,'CAL01',date,'Day',rows,'09:00')
  const days=combineDaily(state.planningDays,[{site:'CAL01',date,shift:'Day',actualHours:9}],{'CAL01|2099-12-22|Day':{plannedHours:888}})
  expect(days).toHaveLength(2)
  expect(days.find(p=>p.shift==='Night').tasks[0].volume).toBe(8)
  expect(days.find(p=>p.shift==='Day')).toMatchObject({plannedHours:4,actualHours:9,plannedStaff:1})
})

test('planner accepts decimal text and full-width keyboard entry without accepting non-numeric strings',async()=>{
  const {decimalText,validDecimal}=await import('../src/plan.js')
  expect(decimalText('１２３．５')).toBe('123.5')
  expect(decimalText('1,200.50')).toBe('1200.50')
  expect(decimalText('4,5')).toBe('4.5')
  for(const invalid of ['1a','1.2.3','-4','0xab','1e3']) {
    expect(validDecimal(invalid)).toBe(false)
    const rows=newPlan()
    rows[0].volume=invalid
    expect(calculate(rows).error).toContain('volume')
  }
})


test('stores individual SoS without EoS for each task and validates assignments',()=>{
  const rows=newPlan(),state={planningDays:[]}
  rows[0].assignments=[{name:'AAA',sos:'08:00'}]
  rows[16]={group:'Customer',process:'Customer A',sub:'Packing',unit:'Box',uph:2,assignments:[{name:'BBB',sos:'09:00'}]}
  savePlan(state,'CAL01','2032-01-01','Day',rows,'08:00',new Date('2031-01-01'))
  expect(state.planningDays[0].plannedNames).toEqual(['AAA','BBB'])
  expect(state.planningDays[0].tasks[16].assignments).toEqual([{name:'BBB',sos:'09:00'}])
  rows[0].assignments[0].sos='25:00'
  expect(calculate(rows).error).toMatch(/start time/)
  rows[0].assignments[0]={name:'',sos:'08:00'}
  expect(calculate(rows).error).toMatch(/name/)
})

test('assignments count once per shift across processes, times and spelling case',()=>{
  const tasks=newPlan(),state={planningDays:[]}
  tasks[0].volume=10
  tasks[0].assignments=[{name:'Ann Li',sos:'00:00'}]
  tasks[1].assignments=[{name:' ann   LI ',sos:'23:59'}]
  Object.assign(tasks[16],{process:'Test',sub:'Pack',unit:'Box',uph:5,assignments:[{name:'ANN LI',sos:'16:00'}]})
  for(const shift of ['Day','Night']) savePlan(state,'CAL01','2099-01-01',shift,tasks,'00:00')
  expect(calculate(tasks)).toMatchObject({staff:1,required:3,names:['Ann Li']})
  state.planningDays[0].plannedStaff=3
  expect(combineDaily(state.planningDays,[]).map(d=>d.plannedStaff)).toEqual([1,1])
  expect(state.planningDays[0].plannedStaff).toBe(3)
})
