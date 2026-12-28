import {test,expect} from 'vitest'
import {checkLocked,started,deviceMinute} from '../electron/shiftTime.mjs'
import {savePlan,newPlan} from '../src/plan.js'

test('uses the active device clock across midnight',()=>{
  const now=new Date(2026,11,22,0,5)
  expect(deviceMinute(now)).toBe('2026-12-22T00:05')
})
test('a start time is mandatory and the saved time controls edits at the boundary',()=>{
  const state={planningDays:[]}
  const save=(start,now)=>savePlan(state,'VAN01','2026-12-22','Swing',newPlan(),start,new Date(now))
  expect(()=>save('','2026-12-22T14:59:00')).toThrow(/start time/)
  save('15:00','2026-12-22T14:59:59')
  const plan=state.planningDays[0]
  expect(started(plan,new Date('2026-12-22T14:59:59'))).toBe(false)
  expect(started(plan,new Date('2026-12-22T15:00:00'))).toBe(true)
  expect(()=>save('17:00','2026-12-22T15:00:00')).toThrow(/started/)
  expect(()=>checkLocked([plan],[],new Date('2026-12-22T15:00:00'))).toThrow(/removed/)
  expect(()=>checkLocked([plan],[structuredClone(plan)],new Date('2026-12-22T15:00:00'))).not.toThrow()
})
