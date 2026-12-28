import {validTime} from '../electron/shiftTime.mjs'
import {isProduction,isTestName} from './exclusions.js'

// Keep clock results out of locked plan records and recompute after edits and reimports.
const byPerson=new WeakMap()
const key=(date,name)=>JSON.stringify([date,String(name).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()])
export const assignmentKey=(plan,person)=>JSON.stringify([plan.site,key(plan.date,person.name),plan.shift,person.sos])
export const matchFor=(p,date)=>byPerson.get(p)?.get(date)
export function siteMatches(state,site){
  const plans=new Map()
  for(const plan of state.planningDays||[]){
    if(plan.site!==site || !plan.planVersion) continue
    for(const task of plan.tasks||[]) for(const a of task.assignments||[]){
      if(!a.name || !validTime(a.sos) || isTestName(a.name)) continue
      const k=key(plan.date,a.name)
      if(!plans.has(k)) plans.set(k,{slots:new Map(),ids:new Set()})
      const [h,m]=a.sos.split(':').map(Number)
      const id=assignmentKey(plan,a)
      plans.get(k).slots.set(id,{id,start:h*60+m,shift:plan.shift})
    }
  }
  const db=state.clocks?.[site]
  if(plans.size && db){
    for(const [i,agency] of db.agencies.entries()){
      if(isTestName(agency)) continue
      const latest=new Map()
      for(const p of [...(db.history?.[i]||[]),...(db.reports[i]?.people||[]),...(db.roster||[]).filter(r=>r.agency===agency)]){
        if(!isProduction(p)) continue
        for(const d of new Set([...Object.keys(p.days||{}),...Object.keys(p.edits||{})])){
          const id=JSON.stringify([agency,p.id,d])
          const punches=p.edits?.[d]??p.days[d]
          if(punches.length) latest.set(id,plans.get(key(d,p.name)))
          else latest.delete(id)
        }
      }
      for(const [id,entry] of latest) entry?.ids.add(id)
    }
  }
  return (p,d)=>{
    const entry=plans.get(key(d,p.name))
    if(!entry) return
    const slots=[...entry.slots.values()]
    if(entry.ids.size>1) return {conflict:'Duplicate clock names',slots}
    if(slots.length===1) return slots[0]
    const rule=p.schedule?.[d]
    const selected=slots.filter(s=>s.start===rule?.start && (!rule.type || rule.type===s.shift))
    return selected.length===1?selected[0]:{conflict:'Multiple shift assignments',slots}
  }
}

export function attachMatches(p,lookup){
  const matches=new Map()
  byPerson.set(p,matches)
  if(!lookup) return
  for(const d of new Set([...Object.keys(p.days),...Object.keys(p.edits||{}),...Object.keys(p.schedule||{})])){
    const match=lookup(p,d)
    if(match) matches.set(d,match)
  }
}

export function recordEnd(ends,p,d,day){
  const match=matchFor(p,d)
  if(!match || !day) return
  if(match.conflict){
    for(const slot of match.slots) ends.set(slot.id,{review:true})
    return
  }
  const a=day.a
  const paired=a.length>=2 && a.length%2===0 && a.every((t,i)=>!i||t>a[i-1]) && day.end-a[0]<=960 && (!p.unmatched?.[d]||p.edits?.[d])
  const record={end:paired?day.end:null,review:day.invalid}
  if(paired && !day.invalid) record.minutes=day.end-a[0]-day.rest
  ends.set(match.id,record)
}

// Allocate each clock record once, across unique process/sub-process combinations.
// These are operational minutes, independent of paid-start overrides.
export function processActuals(plan,ends){
  const allocations=new Map()
  const lines=plan.tasks.map(()=>({minutes:0,matched:0,pending:0,split:false,duplicate:false}))
  plan.tasks.forEach((task,i)=>{
    const process=JSON.stringify([task.group,task.process,task.sub].map(v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()))
    for(const person of task.assignments||[]){
      const id=assignmentKey(plan,person)
      if(!allocations.has(id)) allocations.set(id,new Map())
      const tasks=allocations.get(id)
      if(tasks.has(process)){lines[i].duplicate=true;continue}
      tasks.set(process,i)
    }
  })
  for(const [id,tasks] of allocations){
    const result=ends.get(id)
    for(const index of tasks.values()){
      const line=lines[index]
      if(!result){line.pending++;continue}
      line.matched++
      if(result.review || result.minutes==null){line.pending++;continue}
      line.minutes+=result.minutes/tasks.size
      if(tasks.size>1) line.split=true
    }
  }
  return plan.tasks.map((task,i)=>{
    const info=lines[i]
    if(!info.matched && !(task.assignments||[]).some(a=>ends.has(assignmentKey(plan,a)))) return task
    return {...task,actual:info.minutes/60,clockInfo:info}
  })
}
