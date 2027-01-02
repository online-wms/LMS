import {matchFor} from './planMatch.js'
export const defaults={Day:480,Swing:960,Night:1080}
export const choices={Day:[480,510,540],Swing:[960,1020],Night:[1080,1140,1170,1200]}
export function infer(t,type,starts=defaults){
  const options=[...choices[type],starts[type]].sort((a,b)=>a-b)
  const distance=v=>Math.abs((t<240 && type==='Night'?t+1440:t)-v)
  return options.reduce((best,v)=>distance(v)<distance(best)?v:best)
}
export const categories=['A','B','C','D','E','F']
export const actions={
  A:'Warning letter',B:'Warning letter',C:'Warning letter',
  D:'First warning letter · review 3-day suspension',
  E:'Final warning letter · review 1-week suspension',
  F:'Review termination recommendation'
}
export function detect(t,starts=defaults){
  // Use the next shift's early arrival window, not the closest scheduled
  // start, so a late arrival stays on the prior shift.
  if(t<240 || t>=(Math.min(starts.Night,1080)+1020)/2) return 'Night'
  return t>=Math.min(starts.Swing,960)-90?'Swing':'Day'
}
export function classify(late,status){
  if(status==='No call / no show') return 'E'
  if(status==='Missing punch') return 'B'
  return late<=0?'':late<15?'A':late<30?'B':late<60?'C':'D'
}
export function escalate(base,n){
  return ({A:'ADEF',B:'BDEF',C:'CEF',D:'DF',E:'EF'})[base]?.[Math.min(n-1,({A:3,B:3,C:2,D:1,E:1})[base])]||''
}
export function calculate(p,date,a){
  const rule=p.schedule?.[date]||{}
  const starts=p.starts||defaults
  const plan=matchFor(p,date)
  const conflict=rule.start==null && plan?.conflict
  const source=rule.start!=null?'Confirmed':conflict?'Review':plan?'Shift Plan':'Estimated'
  const type=rule.type||(['Day','Swing','Night'].includes(plan?.shift)?plan.shift:detect(plan?.start??a[0]??starts.Day,starts))
  const scheduled=rule.start??plan?.start??infer(a[0]??starts[type],type,starts)
  const approval=p.approvals?.[date]
  const actual=scheduled>=720 && a[0]<240?a[0]+1440:(a[0]??scheduled)
  const base=approval||conflict?'':classify(actual-scheduled,rule.status)
  const code=base?(p.levels?.[date]||base):''
  const manual=!approval && rule.paidStart!=null
  const start=manual?rule.paidStart:a[0]
  const lateMinutes=Math.max(0,actual-scheduled)
  return {type,scheduled,source,conflict,base,code,start,manual,approval,lateMinutes}
}
export function validPunches(p,date,a,start){
  if(!a.length || a.length%2 || a.some((t,i)=>i && t<=a[i-1]) || a.at(-1)-a[0]>960) return false
  if(!p.edits?.[date] && (a.length===2 || p.unmatched?.[date])) return false
  return start<a[1]
}
export const punchesOn=(p,date)=>p.edits?.[date]??p.days[date]??[]
export function indexPolicy(people,starts){
  const byId=new Map()
  for(const p of people){
    p.starts=starts
    p.levels={}
    const key=String(p.id)
    if(!byId.has(key)) byId.set(key,new Map())
    const dates=byId.get(key)
    for(const d of new Set([...Object.keys(p.days),...Object.keys(p.schedule||{}),...Object.keys(p.edits||{})])){
      dates.set(d,p)
    }
  }
  for(const dates of byId.values()){
    const counts=new Map()
    for(const d of [...dates.keys()].sort()){
      const p=dates.get(d),a=punchesOn(p,d)
      if(p.include===false) continue
      if(p.schedule?.[d]?.status!=='No call / no show' && !validPunches(p,d,a,calculate(p,d,a).start)) continue
      const {base}=calculate(p,d,a)
      if(!base) continue
      // The local shift date determines the evaluation month, even for overnight work.
      const key=d.slice(0,7)+base
      const count=(counts.get(key)||0)+1
      counts.set(key,count)
      p.levels[d]=escalate(base,count)
    }
  }
  return byId
}

const next=d=>new Date(Date.parse(d)+86400000).toISOString().slice(0,10)
export function regroup(p,starts=defaults){
  // Reconstruct calendar cells once for older saved imports.
  if(!p.rawDays){
    p.rawDays={}
    for(const [date,items] of Object.entries(p.days)){
      for(const t of items) (p.rawDays[t>=1440?next(date):date]??=[]).push(t%1440)
    }
  }
  const days={},unmatched={}
  for(const d of Object.keys(p.rawDays).sort()){
    const today=[...p.rawDays[d]].sort((x,y)=>x-y)
    const prev=new Date(Date.parse(d)-86400000).toISOString().slice(0,10)
    const prior=days[prev]||[]
    const edited=p.edits?.[prev]
    if(edited?.some(t=>t>=1440)){
      for(const t of edited.filter(t=>t>=1440)){
        const i=today.indexOf(t-1440)
        if(i>=0) today.splice(i,1)
      }
    }else if(!edited && prior.length%2 && prior[0]>=starts.Swing-90){
      const cutoff=Math.min(720,prior[0]+960-1440)
      const morning=today.filter(t=>t<=cutoff)
      // If the morning contains another complete day, leave ambiguous
      // punches for review instead of silently merging two shifts.
      if(morning.length%2 && !today.some(t=>t>cutoff && t<starts.Swing-90)){
        prior.push(...today.splice(0,morning.length).map(t=>t+1440))
      }
    }
    if(today.length){
      days[d]=today
      if(today[0]<240) unmatched[d]=true
    }
  }
  p.days=days
  p.unmatched=unmatched
}
