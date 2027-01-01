import {it,expect} from 'vitest'
import {newPlan,savePlan} from '../src/plan.js'
import {mergePlanInputs,commitPlan,keyedRows} from '../src/planMerge.js'

function build({tasks,startTime}){
  const state={planningDays:[]}
  savePlan(state,'VAN01','2099-02-01','Day',tasks,startTime)
  return state.planningDays[0]
}
const original=build({tasks:keyedRows(newPlan()),startTime:'08:00'})
const copy=()=>structuredClone(original)
function unexpected(label){throw Error('Unexpected conflict '+label)}

it('merges separate cells and associate additions and recalculates totals',async()=>{
  const a=copy(),b=copy()
  a.tasks[0].volume='5'
  a.tasks[0].assignments=[{name:'Alex',sos:'08:00'}]
  b.tasks[0].assignments=[{name:'Blair',sos:'09:00'}]
  b.tasks[0].siteNotes='Late truck'
  const merged=build(await mergePlanInputs(original,a,b,unexpected))
  expect(merged.plannedNames).toEqual(['Blair','Alex'])
  expect(merged.plannedHours).toBe(10)
  expect(merged.tasks[0].siteNotes).toBe('Late truck')
})
it('rechecks conflicts after another save and keeps independent edits',async()=>{
  const a=copy(),b=copy(),c=copy()
  a.tasks[0].volume='7'
  a.tasks[1].admin='keep this'
  b.tasks[0].volume='8'
  c.tasks[0].volume='9'
  const seen=[]
  const responses=[b,c]
  const send=async body=>responses.length?{conflict:true,current:responses.shift()}:body
  const result=await commitPlan(send,original,a,null,build,(label,mine,saved)=>{
    seen.push([mine,saved]);return saved==='8'
  })
  expect(seen).toEqual([['7','8'],['7','9']])
  expect(result.expected).toEqual(c)
  expect(result.plan.tasks[0].volume).toBe('9')
  expect(result.plan.tasks[1].admin).toBe('keep this')
})
it('keeps the local draft unchanged when review is cancelled or a stale delete fails',async()=>{
  const a=copy(),b=copy()
  a.startTime='07:00'
  b.startTime='06:00'
  const send=async()=>({conflict:true,current:b})
  await expect(commitPlan(send,original,a,null,build,()=>{throw Error('cancelled')})).rejects.toThrow('cancelled')
  expect(a.startTime).toBe('07:00')
  await expect(commitPlan(send,original,null,null,build,unexpected)).rejects.toThrow('before deleting')
})
it('keeps inserted customer rows distinct and anchors subsequent training edits',async()=>{
  const a=copy(),b=copy()
  for(const [i,p] of [a,b].entries()) p.tasks.splice(17,0,{group:'Customer',rowId:'id'+i,process:'Customer '+i,unit:'Pallet',uph:1})
  a.tasks[18].siteNotes='training'
  b.tasks[18].admin='review'
  const result=await mergePlanInputs(original,a,b,unexpected)
  expect(result.tasks.filter(r=>r.group==='Customer')).toHaveLength(3)
  expect(result.tasks[19]).toMatchObject({group:'Training',siteNotes:'training',admin:'review'})
})

it('preserves independent training additions before the Security row',async()=>{
  const a=copy(),b=copy()
  a.tasks.splice(18,0,{...a.tasks[17],rowId:'a',process:'IC Training'})
  b.tasks.splice(18,0,{...b.tasks[17],rowId:'b',process:'PIT Training'})
  b.tasks.find(t=>t.group==='Security').volume=1
  const merged=build(await mergePlanInputs(original,a,b,unexpected))
  expect(merged.tasks.slice(-5).map(t=>t.group)).toEqual(['Training','Training','Training','Security','Special Tasks'])
  expect(merged.plannedHours).toBe(10)
})
