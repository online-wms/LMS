import {assignedNames} from './shiftNames.js'
import {started,validTime} from '../electron/shiftTime.mjs'
import {isTestName} from './exclusions.js'
import processes from './processes.json'
import {digest} from './supervisor.js'

export const training = ['IC Training','Receiving Training','Picking Training','Shipping Training','PIT Training']
export const legacyTraining = ['IC Training','Receiving Training','Picking/Shipping Training','PIT Training']
export async function verifyPlanPin(pin) {
  return await digest(pin,'lms-plan-v1') === '250-8-107-164-163-232-38-12-198-164-8-68-157-73-253-96-147-80-30-222-214-152-221-52-143-113-135-98-24-113-238-212'
}

// Older plans recorded security coverage as a manually named special task.
export const isSecurityRow=row=>row.group==='Security' ||
  (row.group==='Special Tasks' && /^security(?:\s+(?:guards?|shift))?$/i.test(String(row.process??'').trim()))

export const trainingRow=()=>({group:'Training',unit:'Person',uph:0.12})
export function withSecurity(rows){
  if(rows.some(r=>r.group==='Security')) return rows
  const i=rows.findIndex(r=>r.group==='Special Tasks')
  const updated=rows.slice()
  updated.splice(i<0?rows.length:i,0,{group:'Security',unit:'Person',uph:0.1})
  return updated
}

export function newPlan() {
  return withSecurity([
    ...processes.map(([group,process,unit,uph])=>({group,process,unit,uph})),
    {group:'Customer'}, trainingRow(), {group:'Special Tasks'}
  ])
}

export function decimalText(value) {
  const text=String(value??'').normalize('NFKC').trim().replaceAll('。','.')
  if(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) return text.replaceAll(',','')
  return text.replace(/^(\d*),(\d+)$/, '$1.$2')
}
export function validDecimal(value) {
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(value)) && Number.isFinite(+value)
}


const filled = value => value != null && String(value).trim() !== ''
export function calculate(rows) {
  let hours=0, actual=0, error=''
  const lines=rows.map((r,index)=>{
    const hasVolume=filled(r.volume)
    const hasActual=filled(r.actual)
    const active=hasVolume || hasActual
    const custom=['Customer','Special Tasks'].includes(r.group)
    const started=active || r.assignments?.length || (custom && [r.process,r.sub,r.unit,r.uph].some(filled))
    const fail=message=>{error ||= 'Row '+(index+1)+' · '+message}
    for(const {name,sos} of r.assignments||[]){
      if(!filled(name) || isTestName(name)) fail('Enter an associate name.')
      if(!validTime(sos)) fail('Enter the start time for each associate.')
    }
    if (started && r.group!=='Security' && !filled(r.process)) fail('Choose or enter a process.')
    if (started && !filled(r.unit)) fail('Enter a unit.')
    if ((started || filled(r.uph)) && !(validDecimal(r.uph) && +r.uph>0)) fail('UPH must be positive.')
    if (hasVolume && !(validDecimal(r.volume) && +r.volume>=0)) fail('Check volume.')
    if (hasActual && !(validDecimal(r.actual) && +r.actual>=0)) fail('Check actual hours.')
    const planned=hasVolume && validDecimal(r.volume) && validDecimal(r.uph) && +r.uph>0 ? +r.volume/+r.uph : 0
    hours+=planned
    const hoursWorked=validDecimal(r.actual)?Number(r.actual):0
    actual+=hoursWorked
    return active ? {hours:planned,gap:planned-hoursWorked} : null
  })
  if(!Number.isFinite(hours+actual)) error='Check numeric entries.'
  const names=assignedNames(rows)
  const required=Math.round(hours/8*1.2)
  return {lines,hours,actual,gap:hours-actual,names,required,staff:names.length || required,error}
}

export function savePlan(state,site,date,shift,rows,startTime,now=new Date()) {
  const online = import.meta.env?.MODE === 'online'
  if(!validTime(startTime)) throw Error(online ? 'Enter the shift start time in site local time.' : 'Enter the shift start time in device local time.')
  if(started({planVersion:1,site,date,startTime},now,online)) throw Error('Choose a future date and start time. The shift has already started.')
  const result=calculate(rows)
  if(result.error) throw Error(result.error)
  const key=[site,date,shift].join('|')
  const index=state.planningDays.findIndex(p=>[p.site,p.date,p.shift].join('|')===key)
  if(started(state.planningDays[index],now,online)) throw Error('This shift has already started.')
  const plan={site,date,shift,startTime,plannedHours:result.hours,plannedStaff:result.staff,
    plannedNames:result.names,tasks:structuredClone(rows),sourceTitle:'Shift Plan',planVersion:state.planningDays[index]?.planVersion || 2}
  if(index<0) state.planningDays.push(plan)
  else state.planningDays[index]=plan
}
