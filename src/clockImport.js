import {detectAgencies,agencyName} from './agencies.js'
import {regroup} from './policy.js'

// Merge calendar cells before regrouping so an overnight shift can span files.
export function mergeClockReport(db,index,incoming,conflicts){
  const previous=db.reports[index]
  const saved=previous && !previous.manual ? previous : null
  const people=new Map(), changed=new Set()
  for(const person of saved?.people || []){
    regroup(person,db.starts)
    people.set(String(person.id),person)
  }
  for(const person of incoming.people){
    regroup(person,db.starts)
    const id=String(person.id)
    const existing=people.get(id)
    if(!existing){
      for(const date of Object.keys(person.days)) changed.add(date)
      people.set(id,person)
      continue
    }
    for(const [date,punches] of Object.entries(person.rawDays)){
      if(!punches.length) continue
      const old=existing.rawDays[date]
      if(old?.length && old.join()!==punches.join()){
        conflicts.add(db.agencies[index]+' · ID '+id+' · '+date)
      }
      existing.rawDays[date]=punches
    }
    const before=existing.days
    regroup(existing,db.starts)
    for(const date of new Set([...Object.keys(before),...Object.keys(existing.days)])){
      if(before[date]?.join()!==existing.days[date]?.join()){
        changed.add(date)
        if(existing.reviewed) delete existing.reviewed[date]
        if(!existing.edits?.[date] && existing.approvals) delete existing.approvals[date]
      }
    }
  }
  const weeks=[...new Set([...(saved?.weeks || []),...incoming.weeks])].sort()
  db.reports[index]={...saved,...incoming,people:[...people.values()],weeks,
    dept:saved?.dept || incoming.dept,
    from:saved && saved.from<incoming.from?saved.from:incoming.from,
    to:saved && saved.to>incoming.to?saved.to:incoming.to}
  // Compare grouped dates so an overnight change reopens the correct period.
  const verified=db.confirmed?.[index] || {}
  for(const key of Object.keys(verified)){
    const [start,end]=key.split('_')
    if([...changed].some(d=>end ? start<=d && end>=d : start===d.slice(0,7))) delete verified[key]
  }
}

export function stageClockReports(db,reports){
  const staged=structuredClone(db)
  const conflicts=new Set(),added=new Set()
  const agency=db.agencies[db.index]
  const merge=(i,report)=>mergeClockReport(staged,i,report,conflicts)
  let opened=db.index
  for(const report of reports){
    for(const name of detectAgencies(staged,report,merge)) added.add(name)
    const matches=p=>p.dept.toLowerCase()===agency.toLowerCase()
    const people=staged.autoAgencies===false ? report.people :
      report.people.filter(p=>matches(p)||!agencyName(p.dept))
    if(!people.length){
      opened=staged.agencies.indexOf(report.people[0].dept)
      continue
    }
    opened=db.index
    people.forEach(p=>p.include=matches(p))
    merge(opened,{...report,people,dept:people.find(matches)?.dept||''})
  }
  staged.index=opened
  staged.period={mode:'Weekly',start:staged.reports[opened].week}
  return {staged,conflicts:[...conflicts],added:[...added]}
}
